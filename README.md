# 모둠 활동 보드 (classboard)

전자칠판에 모둠별 진행 상황을 띄우고, 모둠 패드에서 진행률·완료·시간 요청·자료 요청·결과물 사진을 보내는 실시간 수업 도구입니다. 찬반 토론과 퀴즈 게임도 지원합니다.

## 구성

| 폴더 | 역할 | 배포 위치 |
|---|---|---|
| `site/` | 전자칠판(`board.html`)과 모둠 패드(`index.html`) 화면 | Netlify (이 저장소와 Git 연결) |
| `server/` | WebSocket 실시간 서버(`server.js`)와 설치 스크립트(`install.sh`) | Vultr (Ubuntu) |

학생 이름·계정은 받지 않습니다(방 코드 + 모둠 선택). 수업 상태는 서버 메모리에만 있으며 서버를 재시작하면 사라집니다.

## 배포

1. **Netlify**: 이 저장소를 연결하면 `netlify.toml` 설정대로 자동 배포됩니다(빌드 명령이 `server/` 파일을 `/server/`로 함께 내보냄).
2. **Vultr**: 전자칠판 화면 → 수업 준비 → 서버 설정 → "Vultr 설치 명령 보기"의 한 줄을 서버 콘솔에서 실행합니다.
   - 80/443 포트를 Caddy·nginx·Apache가 쓰는 경우를 자동으로 구분하며, 기본 주소는 `classboard.<IP>.sslip.io` 입니다.
3. 서버 코드(`server/server.js`)를 바꾼 뒤에는 Vultr에서 설치 명령을 다시 실행해야 반영됩니다. 화면(`site/`)만 바꾼 경우는 Git에 올리면 끝입니다.

## 로컬 시험

```bash
cd server && npm install && node server.js      # ws://localhost:8787
cd site && python3 -m http.server 8080           # http://localhost:8080/board.html?s=localhost:8787 (패드도 ?s=localhost:8787&c=방코드)
```
