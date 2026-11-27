/**
 * firebase-config.js — 합동 비서실의 Firebase 설정 (선택 사항)
 * ────────────────────────────────────────────────────────────
 * Firebase 프로젝트의 웹 앱 설정을 여기에 넣어 두면, 방문자마다
 * "🔥 Firebase 연결" 창에 값을 붙여넣지 않아도 바로 실시간 연결됩니다.
 *
 * ① Firebase 콘솔(https://console.firebase.google.com) → 프로젝트 추가
 * ② 빌드 → Realtime Database → 데이터베이스 만들기
 * ③ 프로젝트 설정(⚙️) → 내 앱 → 웹 앱 추가 → firebaseConfig 복사
 * ④ 아래 null 을 복사한 객체로 바꾸고 저장 → GitHub에 다시 올리기
 *
 * 예시:
 *   export const defaultFirebaseConfig = {
 *     apiKey: "AIzaSy...",
 *     authDomain: "my-desk.firebaseapp.com",
 *     databaseURL: "https://my-desk-default-rtdb.firebaseio.com",
 *     projectId: "my-desk",
 *     storageBucket: "my-desk.firebasestorage.app",
 *     messagingSenderId: "1234567890",
 *     appId: "1:1234567890:web:abcdef123456"
 *   };
 *
 * 주의
 * - `databaseURL` 이 반드시 있어야 합니다. (Realtime Database 주소)
 * - apiKey 는 브라우저에 노출되는 공개 식별자입니다. 보안은 아래
 *   database.rules.json 규칙으로 관리합니다.
 * - 이 파일을 비워 두면( null ) 사이트는 "로컬 데모 모드"로 동작하며,
 *   방문자가 화면에서 직접 설정을 붙여넣을 수도 있습니다.
 */

export const defaultFirebaseConfig = {
  apiKey: "AIzaSyAJMed6LsySnhuOtosF8p8l-7IXPCZl3VI",
  authDomain: "christie-joint-desk.firebaseapp.com",
  databaseURL: "https://christie-joint-desk-default-rtdb.firebaseio.com",
  projectId: "christie-joint-desk",
  storageBucket: "christie-joint-desk.firebasestorage.app",
  messagingSenderId: "773768537845",
  appId: "1:773768537845:web:c3db81672442c6f9b787bc",
  measurementId: "G-W41HNEHPMW"
};

export default defaultFirebaseConfig;
