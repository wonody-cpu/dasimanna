"use client";

import "./recipes.css";
import { FormEvent, useState } from "react";

const times = ["15분 이내", "30분 이내", "1시간 이내", "상관없어요"];
const levels = ["요리 초보", "집밥 메이커", "능숙한 셰프"];
const tastes = ["든든한", "가벼운", "매콤한", "건강한", "새로운"];

export default function Home() {
  const [ingredients, setIngredients] = useState("");
  const [time, setTime] = useState(times[1]);
  const [level, setLevel] = useState(levels[0]);
  const [taste, setTaste] = useState(tastes[0]);
  const [excluded, setExcluded] = useState("");
  const [message, setMessage] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(
      ingredients.trim()
        ? "입력 완료! 다음 단계에서 실제 Food.com 레시피 검색과 AI 추천이 연결됩니다."
        : "먼저 냉장고에 있는 재료를 한 가지 이상 적어주세요.",
    );
  }

  return (
    <main className="legacy-recipes">
      <header className="nav">
        <a className="brand" href="#top" aria-label="홈으로">
          <span className="brand-mark">W</span>
          <span>What&apos;s in My Fridge?</span>
        </a>
        <span className="dataset-badge">Food.com · AI Recipe Finder</span>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="eyebrow">오늘 저녁, 장보기 전에</p>
          <h1>
            냉장고를 열면,
            <br />요리가 시작돼요.
          </h1>
          <p className="intro">
            가진 재료와 지금의 여유를 알려주세요. 실제 레시피 중에서 오늘의 나에게 꼭 맞는 한 끼를 찾아드릴게요.
          </p>
          <div className="trust-row" aria-label="서비스 특징">
            <span>✓ 실제 레시피 기반</span>
            <span>✓ 취향 맞춤 추천</span>
            <span>✓ 낭비 없는 한 끼</span>
          </div>
        </div>

        <form className="recipe-form" onSubmit={submit}>
          <div className="form-heading">
            <div>
              <p className="step">MY KITCHEN</p>
              <h2>무엇을 만들어 볼까요?</h2>
            </div>
            <span className="pan-icon" aria-hidden="true">◒</span>
          </div>

          <label>
            <span>가지고 있는 재료 <b>필수</b></span>
            <textarea
              value={ingredients}
              onChange={(event) => setIngredients(event.target.value)}
              placeholder="예: 닭가슴살, 양파, 달걀, 토마토"
              rows={3}
            />
            <small>쉼표로 구분해 여러 재료를 입력해 주세요.</small>
          </label>

          <div className="two-columns">
            <label>
              <span>조리 가능 시간</span>
              <select value={time} onChange={(event) => setTime(event.target.value)}>
                {times.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>
              <span>나의 요리 실력</span>
              <select value={level} onChange={(event) => setLevel(event.target.value)}>
                {levels.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>

          <fieldset>
            <legend>오늘 끌리는 맛</legend>
            <div className="chips">
              {tastes.map((item) => (
                <button
                  type="button"
                  className={taste === item ? "active" : ""}
                  onClick={() => setTaste(item)}
                  key={item}
                >
                  {item}
                </button>
              ))}
            </div>
          </fieldset>

          <label>
            <span>빼고 싶은 재료 <em>선택</em></span>
            <input
              value={excluded}
              onChange={(event) => setExcluded(event.target.value)}
              placeholder="예: 땅콩, 버섯"
            />
          </label>

          <button className="submit-button" type="submit">내 냉장고로 레시피 찾기</button>
          {message && <p className="form-message" role="status">{message}</p>}
        </form>
      </section>

      <section className="how-it-works">
        <p className="eyebrow">HOW IT WORKS</p>
        <h2>있는 그대로 입력하면 충분해요</h2>
        <div className="steps">
          <article><span>01</span><h3>냉장고 털기</h3><p>보유 재료와 원하는 조건을 편하게 입력해요.</p></article>
          <article><span>02</span><h3>진짜 레시피 검색</h3><p>Food.com 데이터에서 조건에 가까운 요리를 찾아요.</p></article>
          <article><span>03</span><h3>나만의 추천 받기</h3><p>AI가 선택 이유와 조리 팁까지 알기 쉽게 정리해요.</p></article>
        </div>
      </section>
    </main>
  );
}

