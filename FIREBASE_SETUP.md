# Firebase 설정 순서

Supabase 메일 인증이 막히면 Firebase로 진행하면 됩니다. 사용자는 아래 순서만 하면 됩니다.

1. Firebase 콘솔에서 새 프로젝트를 만듭니다.
2. Authentication 메뉴에서 Google 로그인을 켭니다.
3. Firestore Database를 만듭니다.
4. Firestore Rules에 `firebase-rules.txt` 내용을 붙여넣고 게시합니다.
5. 프로젝트 설정에서 웹 앱을 추가하고 Firebase config 값을 확인합니다.
6. `.env.example`을 참고해서 `.env.local` 파일을 만들고 아래 값을 채웁니다.

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_APP_ID=...
```

7. 앱을 다시 실행하면 사이드바에 `Google로 로그인` 버튼이 보입니다.

같은 Google 계정으로 PC와 폰에서 로그인하면 같은 기록을 봅니다.
