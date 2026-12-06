# PGN → GIF (브라우저 렌더링)

PGN을 붙여넣으면 브라우저에서 바로 체스 GIF를 만들어 줍니다. 서버가 없어서 PGN이 외부로 전송되지 않습니다.

## 기능
- 시작/끝 구간 선택 (ply 단위, 수 목록 클릭 → "여기를 시작/끝으로")
- 구간별 속도 (ply 범위별 ms), 첫/마지막 화면 대기 시간
- `[%eval ...]` 코멘트가 있으면 eval 바 표시 (메이트 `#n` 포함, 흑 시점이면 뒤집힘)
- `? ?? ! !! ?! !?` (SAN 접미사 및 NAG `$1`~`$6`)를 움직인 기물 위 배지로 표시, 글리프별 커스텀 이미지 업로드

## 개발
```bash
npm install
npm run dev      # 개발 서버
npm test         # 파서/렌더러/GIF 인코더 Node 검증 (scripts/out 에 결과 저장)
npm run build    # dist/ 생성
```

## 배포 (GitHub → Vercel)
1. 이 폴더를 GitHub 저장소에 push
2. Vercel에서 **Add New → Project** 로 저장소 import
3. Framework Preset은 **Vite** 로 자동 감지됩니다 (Build: `npm run build`, Output: `dist`). 별도 설정 없이 Deploy.

## 구조
| 파일 | 역할 |
|---|---|
| `src/pgn.js` | PGN 토크나이저 + chess.js로 수 적용, eval/글리프 추출 |
| `src/render.js` | Canvas 2D 렌더링 (보드, 기물, 하이라이트, eval 바, 배지) |
| `src/gif.js` | gifenc 인코딩, 구간별 delay 계산 |
| `src/main.js` | UI 로직 |
| `src/pieces.js` | cburnett 기물 SVG |

## 라이선스 유의
기물 세트 cburnett은 GPLv2+ / CC BY-SA 3.0 입니다. 공개 배포 시 출처 표기를 유지하거나 다른 기물 세트로 교체하세요.
