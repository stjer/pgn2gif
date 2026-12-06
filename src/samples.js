export const SAMPLES = {
  plain: `1. d4 e6 2. c4 f5 3. Nc3 Nf6 4. g4 fxg4 5. e4 Bb4 6. e5 Ne4 7. Qxg4 Nxc3 8. a3 Na2+ 9. axb4 Nxc1 10. Qxg7 Rf8 11. Qxh7 Nb3 12. Qh5+ Ke7 13. Ra3 Nxd4 14. Rg3 Nf5 15. Bd3 Nxg3 16. hxg3 d5 17. exd6+ Qxd6 18. Qg5+ Ke8 19. Bg6+ Kd7 20. Rh7+ Kc6 21. Qb5#`,

  // 아래 eval·글리프 값은 기능 시연용 임의 값입니다 (엔진 분석 결과 아님).
  annotated: `[Event "Demo"]
[White "White"]
[Black "Black"]

1. d4 { [%eval 0.2] } e6 { [%eval 0.3] } 2. c4 { [%eval 0.3] } f5 { [%eval 0.6] }
3. Nc3 Nf6 { [%eval 0.5] } 4. g4?! { [%eval -0.3] } fxg4 { [%eval 0.2] }
5. e4 Bb4 { [%eval 0.4] } 6. e5 Ne4!? { [%eval 0.8] } 7. Qxg4?? { [%eval -3.5] }
Nxc3 { [%eval -4.2] } 8. a3 Na2+ { [%eval -4.0] } 9. axb4!! { [%eval 5.5] }
Nxc1 { [%eval 5.1] } 10. Qxg7 { [%eval 6.0] } Rf8 { [%eval 5.6] }
11. Qxh7 Nb3 12. Qh5+ Ke7 { [%eval 7.2] } 13. Ra3 Nxd4? { [%eval #8] }
14. Rg3 Nf5 15. Bd3 Nxg3 16. hxg3 d5 17. exd6+ Qxd6 18. Qg5+ Ke8
19. Bg6+ Kd7 20. Rh7+ Kc6 { [%eval #2] } 21. Qb5# 1-0`,
};
