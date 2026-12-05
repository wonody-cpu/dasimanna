import { randomUUID } from "node:crypto";
import { database, transaction } from "./search-room-db";

export const isCommunityAdmin = (user: { handle: string }) => (process.env.COMMUNITY_ADMIN_HANDLES || "").split(",").map((handle) => handle.trim().toLowerCase()).filter(Boolean).includes(user.handle.toLowerCase());

// Clearly labeled examples are never linked to an actual search room or sent as alerts.
export async function ensureCommunityContent() {
  const db = database();
  if (await db.prepare("SELECT key FROM settings WHERE key='community-content-v2'").get()) return;
  await transaction(async () => {
    if (await db.prepare("SELECT key FROM settings WHERE key='community-content-v2'").get()) return;
    const now = Date.now();
    const examples = [
      { kind: "고민", title: "산책만 나가면 멈춰 서는 콩이, 다들 어떻게 하세요?", author: "콩이네", body: "집에서는 잘 노는데 현관을 나서면 주저앉아요. 억지로 당기지 않고 기다려 주고 있는데, 비슷한 경험이 있으신가요?", photo: "poodle", region: "서울 마포구", age: 8, replies: ["저희도 처음에는 짧게 나갔다 돌아오는 연습부터 했어요.", "같은 고민이었는데 경험 나눠주셔서 감사해요!"] },
      { kind: "나눔", title: "깨끗하게 세탁한 소형 이동가방 나눔해요", author: "보리랑", body: "사이즈가 작아져서 필요한 이웃에게 나눠드리고 싶어요. 소형견용이고 사용감은 조금 있어요. 댓글로 궁금한 점 남겨주세요. (시연용으로 실제 거래는 진행하지 않습니다.)", photo: "", region: "서울 은평구", age: 21, price: 0, replies: ["가방 안쪽 가로 길이가 궁금해요!"] },
      { kind: "판매", title: "사이즈가 맞지 않는 산책 하네스 판매해요", author: "두부집사", body: "실내에서 한 번 착용한 S 사이즈 하네스예요. 우리 아이 체형에는 조금 작아서 올립니다. (시연용으로 실제 거래는 진행하지 않습니다.)", photo: "", region: "서울 서대문구", age: 36, price: 15000, replies: [] },
      { kind: "우리 아이 자랑", title: "콩이의 첫 한강 산책", author: "콩이네", body: "오늘은 바람 냄새 맡느라 발걸음이 유난히 느렸어요. 우리 아이만의 속도로 걷는 중 🌿", photo: "poodle", region: "", age: 12, replies: ["표정만 봐도 행복해 보여요!", "산책 친구 하고 싶어요 🐾"] },
      { kind: "우리 아이 자랑", title: "두부의 햇살 충전 시간", author: "두부집사", body: "새 스카프 하고 창가에서 꾸벅꾸벅. 오늘도 귀여움 담당은 두부예요 ☀️", photo: "maltese", region: "", age: 18, replies: ["하늘색이 정말 잘 어울려요."] },
      { kind: "우리 아이 자랑", title: "귤이의 느긋한 오후", author: "귤이네", body: "가장 따뜻한 자리는 늘 먼저 알아요. 아무것도 안 해도 사랑스러운 우리 집 막내 🍊", photo: "cat", region: "", age: 31, replies: [] },
      { kind: "우리 아이 자랑", title: "보리와 낙엽 길에서", author: "보리랑", body: "사각사각 낙엽 밟는 소리가 신기한 보리. 오늘의 산책도 함께라서 좋았어요.", photo: "mixed", region: "", age: 44, replies: [] },
      { kind: "목격 정보", title: "마포구 공원에서 비슷한 아이를 본 상황 예시", author: "산책하는이웃", body: "목격 글 작성과 댓글 기능을 보여드리는 시연용 게시물입니다. 실제 목격 제보가 아니며 수색방의 단서에는 반영되지 않습니다. 실제로 아이를 보셨다면 장소와 시각, 이동 방향을 남겨주세요.", photo: "mixed", region: "서울 마포구", age: 5, replies: ["목격 시각과 이동 방향을 함께 적으면 확인에 도움이 되겠네요."] },
      { kind: "수색 도움", title: "전단지를 공유할 때 어떤 내용을 넣으면 좋을까요?", author: "이웃집사", body: "아이의 최근 사진과 특징, 잃어버린 동네와 시각을 함께 적고 QR 제보 링크를 전달하는 활용 예시입니다. 실제 실종 신고가 아닌 시연용 이야기예요.", photo: "", region: "서울 은평구", age: 3, replies: [] },
    ];
    for (const item of examples) {
      const id = randomUUID(), created = new Date(now - item.age * 60_000).toISOString();
      await db.prepare("INSERT INTO community VALUES (?,?,?,?,?,?,?,?)").run(id, null, item.kind, item.author, item.title, item.body, created, "demo-content");
      await db.prepare("INSERT INTO community_details VALUES (?,?,?,?,?,?,?,?,?)").run(id, null, null, item.photo ? `/community-examples/${item.photo}.jpg` : "", item.region, "", "", null, null);
      await db.prepare("INSERT INTO community_post_meta VALUES (?,?,?,?,?)").run(id, 1, 0, item.price ?? null, "");
      for (const [index, body] of item.replies.entries()) {
        const replyId = randomUUID();
        await db.prepare("INSERT INTO community VALUES (?,?,?,?,?,?,?,?)").run(replyId, id, "", index ? "몽이네 · 시연" : "이웃집사 · 시연", "", body, new Date(now - (item.age - 1) * 60_000).toISOString(), "demo-content");
      }
    }
    const lessons = [
      { title: "처음 만나는 날, 편안한 자리를 준비해요", body: "새로운 집은 아이에게 낯설 수 있어요. 조용히 쉴 자리와 물그릇, 식기를 미리 준비하고 집 안을 천천히 살펴볼 시간을 주세요.\n가족 모두가 한꺼번에 안으려 하기보다 아이가 스스로 다가올 수 있도록 기다려 주세요. 산책과 놀이, 휴식을 함께 돌볼 계획도 가족끼리 나누어 보세요.", photo: "maltese", source: "https://www.nias.go.kr/companion/new_petBoardView.do?boardSeqNum=16&cmCode=M170711160003945&serial=16" },
      { title: "첫 산책 전, 우리 가족의 준비 목록", body: "아이의 몸에 맞는 목줄이나 하네스와 리드줄, 연락 가능한 인식표를 점검해요. 배변봉투와 물도 챙겨 주세요.\n낯선 길에서는 주변 사람과 동물을 살피고 아이의 반응을 관찰하며 여유 있게 걸어 보세요. 다른 아이에게 다가가기 전에는 보호자에게 먼저 물어봐 주세요.", photo: "poodle", source: "https://www.rspca.org.uk/findapet/adopt/dog" },
      { title: "아이를 맞이하기 전, 가족과 나눌 세 가지", body: "매일 돌볼 시간, 함께 지낼 환경, 가족의 역할을 먼저 이야기해 보세요. 산책과 놀이에 시간을 낼 수 있는지, 아이가 쉬어갈 공간이 있는지 살펴보는 것이 시작입니다.\n공공기관의 입양 전 교육과 안내 자료도 함께 확인해 주세요. 한 사람이 모든 돌봄을 맡기보다 가족이 지속적으로 역할을 나누는 계획을 세워 보세요.", photo: "mixed", source: "https://www.nias.go.kr/companion/new_petBoard.do?cmCode=M210521165508815" },
    ];
    for (const lesson of lessons) {
      const id = randomUUID();
      await db.prepare("INSERT INTO community VALUES (?,?,?,?,?,?,?,?)").run(id, null, "교육", "다시만나 운영팀", lesson.title, lesson.body, new Date(now - 3600_000).toISOString(), "editorial-content");
      await db.prepare("INSERT INTO community_details VALUES (?,?,?,?,?,?,?,?,?)").run(id, null, null, `/community-examples/${lesson.photo}.jpg`, "", "", "", null, null);
      await db.prepare("INSERT INTO community_post_meta VALUES (?,?,?,?,?)").run(id, 0, 1, null, lesson.source);
    }
    await db.prepare("INSERT INTO settings VALUES ('community-content-v2','ready')").run();
  });
}
