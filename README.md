# 돌보고 — 현장 파손·불량 기록 앱

Node.js(Express) + SQLite로 만든 독립 웹앱입니다. 여러 기기(핸드폰, PC)에서 같은 주소로 접속해 같은 기록을 함께 보고 추가할 수 있습니다.

## 로컬에서 실행 (테스트용 — Node.js 설치 필요)

```bash
npm install
npm start
```

브라우저에서 http://localhost:3000 접속.

## 무료로 인터넷에 배포하기 (Render.com)

여러 기기에서 계속 접속하려면 서버가 항상 켜져 있어야 하므로, 무료 클라우드 호스팅인 Render에 올립니다.

1. **GitHub에 이 폴더 올리기**
   - GitHub 계정이 없다면 https://github.com 에서 가입
   - 새 저장소(repository)를 만들고 이 `dolbogo-wms` 폴더를 push
     ```bash
     git init
     git add .
     git commit -m "Initial commit"
     git branch -M main
     git remote add origin <본인의 GitHub 저장소 URL>
     git push -u origin main
     ```

2. **Render에 배포**
   - https://render.com 에서 GitHub 계정으로 가입/로그인
   - "New +" → "Blueprint" 선택 → 방금 올린 GitHub 저장소 선택
   - 저장소에 있는 `render.yaml`을 자동으로 인식해서 웹 서비스 + 디스크(데이터 저장 공간)를 만들어 줍니다
   - "Apply" 클릭하면 몇 분 안에 배포 완료
   - 배포되면 `https://dolbogo-wms.onrender.com` 같은 주소가 생깁니다. 이 주소를 핸드폰/PC 어디서든 열면 같은 기록을 볼 수 있습니다

3. **주의사항**
   - 무료 플랜은 15분간 요청이 없으면 서버가 잠들고, 다음 접속 시 첫 로딩이 20~30초 정도 걸릴 수 있습니다
   - 사진은 압축된 형태로 데이터베이스에 저장됩니다

## 구조

- `server.js` — Express API 서버 (기록 목록 조회 `GET /api/records`, 추가 `POST /api/records`, 삭제 `DELETE /api/records/:id`)
- `public/` — 프론트엔드 (원래 Claude Artifact "돌보고"와 동일한 화면/기능)
- `data.db` — SQLite 데이터베이스 파일 (배포 시 Render 디스크에 저장되어 재배포해도 유지됨)
