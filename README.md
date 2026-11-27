# 합동 비서실 · Joint Desk

여러 사람과 각자의 비서(AI 어시스턴트)가 **방 코드 하나**로 같은 오피스를 쓰는 정적 웹 앱입니다.
GitHub Pages에 그대로 올릴 수 있고(빌드 단계 없음), 실시간 동기화는 **Firebase Realtime Database**가 맡습니다.
Firebase 설정이 없으면 **로컬 데모 모드**로 바로 동작합니다.

---

## 1. 화면 구성

| 공간 | 내용 |
| --- | --- |
| 🏛️ **대회의실** | 전체 지시·보고 피드. 메시지마다 **답장**(인용)과 **@멘션**, 내 메시지 삭제 |
| 💙 **지휘실** | **공동 할 일**(담당·우선순위·마감·상태 전환)과 **공동 일정·마감** |
| ☕ **라운지** | 가벼운 메모·링크·스크래치패드, 중요 메모 상단 고정 |
| 오른쪽 **참여 멤버** | 아바타 이모지·이름·역할·비서 이름·마지막 활동·온라인 점 |
| 상단 | 실시간 접속 인원(ON N명), 🔑 멤버별 접속 안내, 🔥 Firebase 연결, 로그아웃 |

- 방 코드·이름·비서 이름·역할·아바타는 `localStorage`에 저장되어 새로고침해도 유지됩니다.
- 초대 링크(`?room=방코드`)로 들어오면 방 코드가 자동 입력됩니다.
- 상단 사무실 이름(예: `크리스티 합동 비서실` / `피코 지휘 데스크`)은 ✎ 버튼 또는 **🔑 멤버별 접속 안내 → 사무실 이름**에서 바꿀 수 있고, 방 멤버 모두에게 공유됩니다. (모바일에서는 안내 창에서 변경)

## 2. 파일

```
joint-secretary-office/
├── index.html            화면 구조
├── styles.css            디자인 (아이보리·화이트·포레스트·샴페인골드)
├── app.js                Firebase v10 모듈 SDK + 로컬 데모 저장소
├── firebase-config.js    Firebase 설정 (기본 null = 데모 모드)
├── database.rules.json   Realtime Database 보안 규칙 템플릿
├── .nojekyll             GitHub Pages의 Jekyll 처리 생략
└── README.md
```

모든 경로는 상대 경로(`./styles.css`, `./app.js`, `./firebase-config.js`)라서
`https://<아이디>.github.io/<저장소>/` 같은 하위 경로에서도 그대로 동작합니다.

## 3. GitHub Pages에 올리기 (5분)

1. GitHub에서 새 저장소를 만듭니다. (예: `joint-secretary-office`, Public)
2. 이 폴더의 파일 6개를 저장소 루트에 올립니다.
   - 웹: **Add file → Upload files** 로 전부 끌어다 놓고 Commit
   - 또는 터미널:
     ```bash
     git init
     git add .
     git commit -m "합동 비서실 v1"
     git branch -M main
     git remote add origin https://github.com/<아이디>/<저장소>.git
     git push -u origin main
     ```
3. 저장소 **Settings → Pages → Build and deployment**
   - Source: **Deploy from a branch**
   - Branch: **main** / 폴더: **/(root)** → Save
4. 1~2분 뒤 `https://<아이디>.github.io/<저장소>/` 가 열립니다.
   - 첫 화면에서 바로 방을 만들 수 있습니다(로컬 데모 모드).

> 파일을 수정한 뒤에는 Commit만 하면 1분 안에 사이트에 반영됩니다.

## 4. Firebase 실시간 연결

### 4-1. 프로젝트 만들기

1. <https://console.firebase.google.com> → **프로젝트 추가**
2. 왼쪽 **빌드 → Realtime Database → 데이터베이스 만들기**
   - 위치 선택 → **테스트 모드로 시작** (나중에 규칙 교체)
3. **프로젝트 설정(⚙️) → 내 앱 → 웹 앱 추가(`</>`)** → 표시되는 `firebaseConfig` 복사

```js
const firebaseConfig = {
  apiKey: "AIza…",
  authDomain: "my-desk.firebaseapp.com",
  databaseURL: "https://my-desk-default-rtdb.firebaseio.com",
  projectId: "my-desk",
  storageBucket: "my-desk.firebasestorage.app",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef"
};
```

`databaseURL` 이 **반드시** 있어야 합니다. (Realtime Database 주소)

### 4-2. 사이트에 넣는 두 가지 방법

**방법 A — 모든 방문자에게 적용 (권장)**
`firebase-config.js` 의 `null` 을 복사한 객체로 바꿉니다.

```js
export const defaultFirebaseConfig = {
  apiKey: "AIza…",
  authDomain: "my-desk.firebaseapp.com",
  databaseURL: "https://my-desk-default-rtdb.firebaseio.com",
  projectId: "my-desk",
  appId: "1:1234567890:web:abcdef"
};
```

**방법 B — 이 브라우저에만 적용**
사이트 오른쪽 위 **🔥 Firebase 연결** → `firebaseConfig` 붙여넣기 → **저장하고 연결**.
설정은 `localStorage`에 저장되고 즉시 연결됩니다. (다른 기기에서는 다시 입력)

연결되면 상단 배지가 **🟢 실시간 연결됨** 으로 바뀌고, 멤버·메시지·할 일·일정·메모가 실시간으로 오갑니다.

### 4-3. 보안 규칙 넣기

Realtime Database → **규칙** 탭에 `database.rules.json` 내용을 붙여넣고 **게시**합니다.
규칙은 `rooms/<방코드>` 아래만 읽고 쓸 수 있게 하고, 각 항목의 필수 필드와 글자 수를 검사합니다.

## 5. 사용법

1. **방 코드**(예: `kim-desk`)와 내 이름, 비서 이름, 역할, 아바타를 정하고 **비서실 입장**.
2. **🔑 멤버별 접속 안내**에서 **초대 링크 복사** → 동료·비서에게 전달.
3. 받은 사람은 링크를 열고 이름·비서 이름·역할만 넣으면 같은 방에 들어옵니다.
4. 대회의실에서 지시·보고. 메시지에 마우스를 올리면 **답장 / 삭제**가 나타납니다.
   - `@` 버튼으로 멤버를 멘션하거나 `@이름` 을 직접 입력합니다.
   - Enter 전송, Shift+Enter 줄바꿈.
5. 지휘실에서 할 일(담당·긴급·마감일)과 일정을 등록합니다. 할 일 왼쪽 동그라미를 누르면 `할 일 → 진행 중 → 완료` 순환.
6. 라운지에 메모·링크를 남기고, 중요한 메모는 **고정**.

## 6. 데이터 구조

```
rooms/{roomId}
├── meta      { officeName, subtitle }
├── presence  { p-<clientId>: { name, assistant, role, emoji, client, online, joinedAt, lastSeen } }
├── messages  { id: { text, author, assistant, role, emoji, client, createdAt, replyTo? } }
├── tasks     { id: { title, assignee, priority, due, status, createdAt, createdBy, client } }
├── notes     { id: { text, author, assistant, role, emoji, client, pinned, createdAt } }
└── events    { id: { title, date, time, owner, note, createdAt, client } }
```

- 접속 표시는 `.info/connected` + `onDisconnect` 로 처리합니다. 창을 닫으면 `online:false` 로 바뀌고 24시간 뒤 자동 정리됩니다.
- 로컬 데모 모드의 데이터는 `localStorage`의 `jso.demo.<방코드>.v1` 에만 저장됩니다.

## 7. 보안 주의

- 이 앱은 **로그인 없이 방 코드만으로** 입장합니다. 방 코드를 아는 사람은 누구나 그 방의 내용을 읽고 쓸 수 있습니다.
- 따라서 **민감정보(비밀번호, 카드번호, 주민번호, 사적 주소, 건강정보 등)는 올리지 마세요.**
- 규칙을 더 조이려면 Firebase **Authentication → 익명 로그인**을 켜고
  `".read": "auth != null"`, `".write": "auth != null"` 로 바꾸는 것을 권장합니다.
  (그 경우 `app.js` 의 `loadFirebaseSdk` 근처에 `getAuth`/`signInAnonymously` 를 추가해야 합니다.)

## 8. 로컬에서 미리 보기

```bash
cd joint-secretary-office
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080
```

`file://` 로 바로 열면 ES 모듈 보안 정책 때문에 동작하지 않을 수 있습니다. 위처럼 간단한 서버를 쓰세요.

## 9. 문제 해결

| 증상 | 확인 |
| --- | --- |
| `Firebase 연결 오류` | `databaseURL` 포함 여부, Realtime Database 생성 여부 |
| `permission denied` | 콘솔 **규칙** 탭에 `database.rules.json` 게시 |
| 값이 저장되지 않음 | 테스트 모드 규칙이 만료되지 않았는지, 브라우저 콘솔 오류 확인 |
| GitHub Pages 404 | Settings → Pages 의 브랜치/폴더가 `main` / `(root)` 인지 |
| 스타일이 깨짐 | `styles.css` 가 같은 폴더에 있는지(대소문자 포함) |
| 한글이 깨짐 | 파일 인코딩 UTF-8 확인 |

---

Made for a quiet shared desk. · 합동 비서실 · Joint Desk
