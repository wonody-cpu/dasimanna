"""Food.com 원본 레시피를 분석·정제하고 RAG 검색용 표본을 생성한다."""

from __future__ import annotations

import argparse
import ast
import json
import math
import re
import unicodedata
from pathlib import Path
from typing import Any

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "data" / "raw" / "RAW_recipes.csv"
DEFAULT_OUTPUT_DIR = ROOT / "data" / "processed"
RANDOM_SEED = 20261201
MAX_VALID_MINUTES = 24 * 60
TARGET_SIZE = 5_000

# 영미권에서 흔히 쓰는 동일·유사 재료명을 대표 표현으로 통합한다.
SYNONYMS = {
    "scallion": "green onion",
    "scallions": "green onion",
    "spring onion": "green onion",
    "spring onions": "green onion",
    "green onions": "green onion",
    "bell peppers": "bell pepper",
    "capsicum": "bell pepper",
    "capsicums": "bell pepper",
    "garbanzo bean": "chickpea",
    "garbanzo beans": "chickpea",
    "chickpeas": "chickpea",
    "aubergine": "eggplant",
    "aubergines": "eggplant",
    "eggplants": "eggplant",
    "courgette": "zucchini",
    "courgettes": "zucchini",
    "zucchinis": "zucchini",
    "confectioners sugar": "powdered sugar",
    "confectioner s sugar": "powdered sugar",
    "icing sugar": "powdered sugar",
    "coriander leaves": "cilantro",
    "minced beef": "ground beef",
    "rapeseed oil": "canola oil",
}

# 단순 어미 제거가 의미를 훼손하는 단어는 단수화 대상에서 제외한다.
SINGULAR_EXCEPTIONS = {
    "asparagus",
    "couscous",
    "molasses",
    "hummus",
    "watercress",
}

CATEGORY_RULES = [
    ("breakfast", {"breakfast", "brunch"}),
    ("dessert", {"desserts", "cookies-and-brownies", "cakes", "pies-and-tarts", "frozen-desserts"}),
    ("bread", {"breads", "yeast", "quick-breads"}),
    ("soup_stew", {"soups-stews", "stews", "chowders"}),
    ("salad", {"salads"}),
    ("pasta_rice", {"pasta", "rice", "pasta-rice-and-grains"}),
    ("seafood", {"fish", "shellfish", "seafood"}),
    ("chicken", {"chicken", "poultry"}),
    ("beef", {"beef"}),
    ("pork", {"pork"}),
    ("vegetarian", {"vegetarian", "vegan"}),
    ("side_dish", {"side-dishes", "vegetables"}),
    ("beverage", {"beverages", "smoothies"}),
    ("snack_appetizer", {"appetizers", "snacks", "lunch-snacks"}),
]


def parse_list_safely(value: Any) -> list[Any]:
    """문자열 목록을 ast.literal_eval로만 파싱하고 비정상 값은 빈 목록으로 처리한다."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return []
    if isinstance(value, list):
        return value
    if not isinstance(value, str) or not value.strip():
        return []
    try:
        parsed = ast.literal_eval(value)
    except (ValueError, SyntaxError, TypeError, MemoryError, RecursionError):
        return []
    return parsed if isinstance(parsed, list) else []


def singularize_word(word: str) -> str:
    """재료 검색에 필요한 범위에서만 보수적으로 영어 단수형을 만든다."""
    if word in SINGULAR_EXCEPTIONS or len(word) <= 3:
        return word
    if word.endswith("ies") and len(word) > 4:
        return f"{word[:-3]}y"
    if word.endswith(("ches", "shes", "xes", "zes")):
        return word[:-2]
    if word.endswith("oes") and len(word) > 4:
        return word[:-2]
    if word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def normalize_ingredient(value: Any) -> str:
    """대소문자·기호·단복수·주요 동의어를 정규화하되 원본 열은 변경하지 않는다."""
    text = unicodedata.normalize("NFKC", str(value)).lower().strip()
    text = text.replace("&", " and ")
    text = re.sub(r"\([^)]*\)", " ", text)
    text = re.sub(r"[^a-z0-9\s-]", " ", text)
    text = re.sub(r"[-\s]+", " ", text).strip()
    if not text:
        return ""
    if text in SYNONYMS:
        return SYNONYMS[text]
    normalized = " ".join(singularize_word(word) for word in text.split())
    return SYNONYMS.get(normalized, normalized)


def estimate_difficulty(minutes: int, n_ingredients: int, n_steps: int) -> str:
    """시간·재료 수·단계 수에 기반한 휴리스틱임을 값에 명시한다."""
    score = 0
    score += 0 if minutes <= 20 else 1 if minutes <= 45 else 2
    score += 0 if n_ingredients <= 6 else 1 if n_ingredients <= 9 else 2
    score += 0 if n_steps <= 5 else 1 if n_steps <= 9 else 2
    if score <= 1:
        return "추정: 쉬움"
    if score <= 4:
        return "추정: 보통"
    return "추정: 어려움"


def classify_recipe(row: pd.Series) -> str:
    """표본 다양성 확보를 위해 태그를 우선 사용해 넓은 음식 유형을 부여한다."""
    tags = {str(tag).lower().strip() for tag in row["tags"]}
    for category, keywords in CATEGORY_RULES:
        if tags & keywords:
            return category
    return "other"


def diverse_sample(frame: pd.DataFrame, target: int, seed: int) -> pd.DataFrame:
    """유형별 최소 표본을 먼저 뽑고 나머지는 전체 분포에서 재현 가능하게 선정한다."""
    if len(frame) <= target:
        selected = frame.copy()
    else:
        category_count = frame["_category"].nunique()
        minimum_per_category = min(100, max(1, target // max(category_count * 4, 1)))
        base_parts = []
        for index, (_, group) in enumerate(frame.groupby("_category", sort=True)):
            base_parts.append(
                group.sample(n=min(minimum_per_category, len(group)), random_state=seed + index)
            )
        base = pd.concat(base_parts).drop_duplicates(subset=["id"])
        remaining_count = target - len(base)
        pool = frame.loc[~frame.index.isin(base.index)]
        remainder = pool.sample(n=remaining_count, random_state=seed) if remaining_count > 0 else pool.iloc[0:0]
        selected = pd.concat([base, remainder])

    # 같은 5,000개 표본의 앞부분도 다양한 유형을 담도록 유형별 순번으로 교차 정렬한다.
    selected = selected.sample(frac=1, random_state=seed).copy()
    selected["_category_rank"] = selected.groupby("_category").cumcount()
    selected = selected.sort_values(["_category_rank", "_category", "id"], kind="stable")
    return selected.drop(columns=["_category_rank"]).reset_index(drop=True)


def build_embedding_text(row: pd.Series) -> str:
    """레시피 한 건 전체를 검색 단위로 사용하며 별도 토큰 청킹은 하지 않는다."""
    description = str(row["description"]).strip() or "설명 없음"
    return "\n".join(
        [
            f"이름: {row['name']}",
            f"재료: {', '.join(row['normalized_ingredients'])}",
            f"설명: {description}",
            f"태그: {', '.join(str(tag) for tag in row['tags'])}",
            f"조리 시간: {int(row['minutes'])}분",
        ]
    )


def missing_summary(frame: pd.DataFrame) -> dict[str, int]:
    """열별 결측값 개수를 JSON 직렬화 가능한 형태로 반환한다."""
    return {column: int(count) for column, count in frame.isna().sum().items()}


def preprocess(input_path: Path, output_dir: Path) -> dict[str, Any]:
    """원본을 분석하고 정제한 뒤 중첩된 30·1,000·5,000개 JSON 표본을 저장한다."""
    if not input_path.exists():
        raise FileNotFoundError(f"원본 CSV를 찾을 수 없습니다: {input_path}")

    raw = pd.read_csv(input_path, low_memory=False)
    required = {
        "id", "name", "description", "ingredients", "minutes", "steps", "tags",
        "n_ingredients", "n_steps",
    }
    missing_columns = sorted(required - set(raw.columns))
    if missing_columns:
        raise ValueError(f"필수 열이 없습니다: {', '.join(missing_columns)}")

    report: dict[str, Any] = {
        "input_path": str(input_path),
        "raw_rows": int(len(raw)),
        "raw_columns": list(raw.columns),
        "raw_missing": missing_summary(raw),
        "exact_duplicate_rows": int(raw.duplicated().sum()),
        "duplicate_ids": int(raw.duplicated(subset=["id"]).sum()),
    }

    # 목록형 열은 임의 코드 실행이 불가능한 literal_eval로만 파싱한다.
    for column in ("ingredients", "steps", "tags"):
        raw[column] = raw[column].map(parse_list_safely)

    raw["minutes"] = pd.to_numeric(raw["minutes"], errors="coerce")
    raw["id"] = pd.to_numeric(raw["id"], errors="coerce")
    raw["name"] = raw["name"].fillna("").astype(str).str.strip()
    raw["description"] = raw["description"].fillna("").astype(str).str.strip()

    valid_time = raw["minutes"].between(1, MAX_VALID_MINUTES, inclusive="both")
    valid_ingredients = raw["ingredients"].map(len).gt(0)
    valid_steps = raw["steps"].map(len).gt(0)
    valid_identity = raw["id"].notna() & raw["name"].ne("")

    report["removed_invalid_time"] = int((~valid_time).sum())
    report["removed_missing_ingredients"] = int((~valid_ingredients).sum())
    report["removed_missing_steps"] = int((~valid_steps).sum())
    report["removed_missing_id_or_name"] = int((~valid_identity).sum())

    cleaned = raw.loc[valid_time & valid_ingredients & valid_steps & valid_identity].copy()
    # 목록형 열은 해시할 수 없으므로 원본에서 집계한 완전 중복 대신 고유 ID를 기준으로 제거한다.
    cleaned = cleaned.drop_duplicates(subset=["id"], keep="first")
    cleaned["id"] = cleaned["id"].astype("int64")
    cleaned["minutes"] = cleaned["minutes"].astype("int64")
    cleaned["n_ingredients"] = cleaned["ingredients"].map(len).astype("int64")
    cleaned["n_steps"] = cleaned["steps"].map(len).astype("int64")
    report["cleaned_rows"] = int(len(cleaned))

    eligible = cleaned.loc[
        cleaned["minutes"].le(60) & cleaned["n_ingredients"].le(12)
    ].copy()
    eligible["normalized_ingredients"] = eligible["ingredients"].map(
        lambda values: list(dict.fromkeys(filter(None, (normalize_ingredient(value) for value in values))))
    )
    eligible = eligible.loc[eligible["normalized_ingredients"].map(len).gt(0)].copy()
    eligible["difficulty_estimate"] = eligible.apply(
        lambda row: estimate_difficulty(
            int(row["minutes"]), int(row["n_ingredients"]), int(row["n_steps"])
        ),
        axis=1,
    )
    eligible["_category"] = eligible.apply(classify_recipe, axis=1)
    eligible["embedding_text"] = eligible.apply(build_embedding_text, axis=1)
    # 개별 Food.com URL 패턴을 원본만으로 검증할 수 없으므로 URL을 만들지 않는다.
    eligible["source_url"] = None
    eligible["source_dataset"] = "Kaggle Food.com Recipes and Interactions (RAW_recipes.csv)"
    report["eligible_rows"] = int(len(eligible))

    actual_target = min(TARGET_SIZE, len(eligible))
    sampled = diverse_sample(eligible, actual_target, RANDOM_SEED)
    report["sampled_rows"] = int(len(sampled))
    report["sample_category_counts"] = {
        str(key): int(value) for key, value in sampled["_category"].value_counts().sort_index().items()
    }

    output_columns = [
        "id", "name", "description", "ingredients", "normalized_ingredients",
        "minutes", "steps", "tags", "n_ingredients", "n_steps",
        "difficulty_estimate", "embedding_text", "source_url", "source_dataset",
    ]
    sampled = sampled[output_columns]
    output_dir.mkdir(parents=True, exist_ok=True)
    outputs = {
        "recipes_sample.json": min(30, len(sampled)),
        "recipes_1000.json": min(1_000, len(sampled)),
        "recipes.json": len(sampled),
    }
    for filename, size in outputs.items():
        records = sampled.iloc[:size].to_dict(orient="records")
        (output_dir / filename).write_text(
            json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    report["outputs"] = outputs
    report["sample_preview"] = sampled.head(5)[
        ["id", "name", "minutes", "n_ingredients", "n_steps", "difficulty_estimate"]
    ].to_dict(orient="records")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Food.com 레시피 전처리 및 표본 생성")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="RAW_recipes.csv 경로")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="JSON 출력 디렉터리")
    args = parser.parse_args()

    report = preprocess(args.input.resolve(), args.output_dir.resolve())
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
