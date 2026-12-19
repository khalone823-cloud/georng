# 광물 RNG 온라인

## Render 배포
1. 이 폴더를 GitHub 저장소로 올립니다.
2. Render → New → Web Service → 저장소 선택
3. Build Command: `npm install` / Start Command: `npm start`
4. 배포가 끝나면 나오는 `https://….onrender.com` 주소로 접속하면 멀티플레이가 켜집니다.

전시장과 접속자 목록은 서버 메모리에만 저장되어서 서버가 재시작되면 비워지고,
각자 다시 접속하면 자기 전시장이 다시 올라갑니다. 진행 상황(돈, 강화, 가방)은 각자 브라우저에 저장됩니다.
