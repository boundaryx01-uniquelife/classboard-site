# 모둠 활동 보드 (classboard) — 작업 지침

교실 전자칠판(`board.html`) + 모둠 패드(`index.html`) 실시간 도구. 답변은 짧게 한국어로, **검증 안 된 건 "검증 안 됨"이라고 말한다.**

## 구성
- `site/` 정적 화면: `board.html`(전자칠판), `index.html`(모둠 패드), `common.js`, `style.css`, `config.js`(`CB_SERVER`=기본 서버 `classboard.167-179-66-200.sslip.io`, 학생 QR에는 `s=` 없음), `qrcode.js`(외부 라이브러리, 수정 금지).
- `server/` WebSocket 서버: `server.js`(ws 8.18.3), `install.sh`(Vultr 설치), `package.json`.
- `netlify.toml`: publish=`site`, 빌드 명령이 `server/{server.js,package.json,install.sh}`를 `site/server/`로 복사(Vultr 설치 스크립트가 내려받음). 이 세 파일 목록을 바꾸면 빌드 명령도 같이 고칠 것.
- 서버 프로토콜은 `server.js`가 기준(진행률은 0/25/50/75, 100%는 `done`으로만·완료 중 진행률 무시, 요청은 `timeReq`/`helpReq` 두 칸, 퀴즈 끝은 `qend`, 방 코드 4자리, 교사 key, 모드 task/debate/quiz, 방 최대 300·유휴 6시간 폐기, 사진 data URL 900,000자 제한).

## 운영 환경
- 프런트: Netlify `classboard-site.netlify.app`, **main 푸시마다 자동 배포**.
- 백엔드: Vultr Ubuntu. 같은 서버에서 **기존 서비스가 nginx로 80/443 사용 중** — `busan.`, `mcp.`, 맨 IP sslip.io 주소는 **다른 서비스 것이므로 절대 건드리지 않는다**(nginx 설정 수정·재시작 제안 금지, 이 서비스 파일만 다룸).
- 보드 서버: `classboard.167-179-66-200.sslip.io` → nginx(`/etc/nginx/sites-available/classboard`) → `127.0.0.1:8787`. systemd 서비스 `classboard`, `ALLOWED_ORIGINS=https://classboard-site.netlify.app`(Netlify 미리보기 `*--classboard-site.netlify.app`도 서버 코드가 허용).
- 사용자는 Netlify·Vultr 유료 계정 보유(배포 제안 시 우선 활용).

## 배포 규칙 (반드시 지킬 것)
- `site/`만 바뀜 → main 푸시로 끝.
- `server/`가 바뀜 → **사용자가 Vultr에서 설치 명령을 다시 실행해야 반영된다. 푸시 후 보고에 반드시 이 사실을 알린다.** 설치 명령은 전자칠판 → 수업 준비 → 서버 설정 → "Vultr 설치 명령 보기". `install.sh` 변경은 nginx 설정을 건드릴 수 있으므로 특히 신중히(기존 사이트 영향 없는지 확인).
- 서버를 재시작하면 모든 수업 방이 사라진다(상태는 메모리). 수업 시간대 재설치는 피하라고 알린다.

## 원칙
- 학생 개인정보(이름·계정)를 받지 않는다. 방 코드 + 모둠 선택만. 입력란·저장 항목을 늘릴 때도 지킨다.
- 상태는 서버 메모리에만. DB·파일 저장 추가 금지(바꾸려면 먼저 사용자에게 확인).
- 색: 보라가 아이덴티티(`--pur`). **녹색은 완료 하이라이트(`--done`)에만 쓰고 녹색 배경 금지.**
  - 확인된 사항: `common.js`의 모둠 색상표 `COL`에 녹색 계열(`#2bb673`, `#84cc16`, `#14b8a6`)이 있음 — 원칙과 충돌 가능. 바꾸기 전 사용자에게 확인.
- 라이트/다크 모두 `light-dark()` 변수 사용(`style.css`). 하드코딩 색 추가 지양.

## 작업 방식
1. 수정 후 로컬 시험: `cd server && npm install && node server.js`(ws://localhost:8787) + `cd site && python3 -m http.server 8080`, 칠판·패드 모두 주소에 `?s=localhost:8787`(패드는 `&c=방코드`)을 붙여 연다(QR에는 s=가 없음).
2. Playwright로 **다중 접속**(전자칠판 1 + 모둠 패드 2개 이상, 방 만들기→입장→진행률·완료·요청·사진·토론·퀴즈 등 바뀐 기능) 시험 후 결과 보고.
3. 보고 뒤 main에 푸시. 시험하지 않은 부분은 "검증 안 됨"으로 명시. 표본이 작으면 작다고 말한다.
4. 완료 로그 ≠ 성공. 실패는 조용히 넘기지 않는다.

## 토큰·모델 효율
- 상위 모델은 설계·판단·종합·최종 보고에만. 탐색·반복 수정·시험 실행·로그 요약은 하위 에이전트(Haiku=결정적·반복, Sonnet=다파일 수정·회귀, Opus=설계·보안·난제)에 맡기되, 몇 번의 호출로 끝나는 일은 직접 한다.
- 독립 작업은 병렬, 같은 파일 수정은 메인 한 곳. 큰 출력은 요약·필터해서 본다.

## 커밋 기록 규칙 (어느 AI 도구·모델로 작업했는지)
- 모든 커밋 메시지 끝에 작업 도구·모델과 계정을 남긴다.
  - Claude: `Co-Authored-By: Claude <모델 이름> <noreply@anthropic.com>` + `Claude-Session: <세션 링크>`
  - 다른 도구(Codex·Antigravity·ChatGPT 등): `Co-Authored-By: <도구 이름> (<모델 이름>)` 같은 형식으로 같은 위치에.
  - 계정: `Account: GitHub boundaryx01-uniquelife` 줄을 추가한다.
- **이 저장소는 공개(public)** — 이메일·비밀번호·토큰 등 개인정보·인증정보는 커밋 메시지와 파일에 쓰지 않는다(계정은 GitHub 계정명만).
- 모델 이름은 확인된 값만 쓴다(추측 금지). 도구 이름과 모델 이름을 섞지 않는다.
- `PROJECT_AGENTS.json`의 `agents`에도 도구 이름·역할·날짜를 추가한다(다른 도구 기록은 지우지 않는다).
