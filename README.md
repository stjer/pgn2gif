# PGN → GIF (브라우저 렌더링)

PGN을 붙여넣으면 브라우저에서 바로 체스 GIF를 만들어 줍니다. 서버가 없어서 PGN이 외부로 전송되지 않습니다.

## 기능
- 시작/끝 구간 선택 (ply 단위, 수 목록 클릭 → "여기를 시작/끝으로")
- 구간별 속도 (ply 범위별 ms), 첫/마지막 화면 대기 시간
- `[%eval ...]` 코멘트가 있으면 eval 바 표시 (메이트 `#n` 포함, 흑 시점이면 뒤집힘)
- `? ?? ! !! ?! !?` (SAN 접미사 및 NAG `$1`~`$6`)를 움직인 기물 위 배지로 표시, 글리프별 커스텀 이미지 업로드
- 체스판 5가지 테마와 밝은/어두운 칸의 직접 선택
- Stockfish 19 Lite가 기기 안에서 장면별 평가와 추천 수 분석 (엔진 약 1.8MB)
- 선택한 수부터 끝 수까지 자막, PNG/JPEG/WebP 또는 움직이는 GIF를 넣고 미리보기에서 드래그해 위치 조절
- 애니메이션 GIF는 원래 속도로 움직이고, 보드와 합쳐서 GIF·MP4·WebM으로 저장

분석과 미디어 처리는 브라우저에서 실행하며 PGN과 이미지 파일은 서버로 보내지 않습니다. 테마·분석·자막·이미지는 새로고침하면 초기화됩니다. 업로드는 파일당 20MB와 이미지 1,600만 픽셀로 제한합니다. GIF는 1,000장면 이하, 합성 GIF는 크기에 따라 1,500장 또는 1억 픽셀, 동영상은 12,000프레임·예상 파일 120MB까지 지원합니다. GIF 색상 변환은 별도 브라우저 작업에서 수행해 화면 멈춤을 줄입니다.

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
| `src/gif-encoder.worker.js` | GIF 색상 변환과 인코딩 (별도 브라우저 작업) |
| `src/media.js` | 애니메이션 이미지와 장면 시간축 구성, 장면 합성 |
| `src/layers.js` | 자막·이미지 편집과 위치 조정 |
| `src/engine.js` | Stockfish 로컬 분석 worker |
| `src/video.js` | MP4/WebM 인코딩 |
| `src/main.js` | UI 로직 |
| `src/pieces.js` | cburnett 기물 SVG |

Stockfish.js는 GPLv3로 배포합니다. 경량 엔진 파일과 전체 라이선스는 `public/engine/` 및 `public/stockfish-license.txt`에 포함합니다. 기물 세트 cburnett은 GPLv2+ / CC BY-SA 3.0입니다. 공개 배포 시 두 라이선스와 출처 표기를 함께 유지하세요.

## 라이선스 유의
기물 세트 cburnett은 GPLv2+ / CC BY-SA 3.0 입니다. 공개 배포 시 출처 표기를 유지하거나 다른 기물 세트로 교체하세요.
