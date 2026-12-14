# RoomFlip AI — 1인 유니콘 1호 제품 MVP 실행 플레이북

## 1. 핵심 가치 및 포지셔닝
- **한 줄 정의:** 방 사진 1장을 올리면 15초 만에 원하는 인테리어 스타일로 변환해 주고, 그대로 따라 살 수 있는 DIY 쇼핑 리스트까지 뽑아주는 모바일 웹앱.
- **타겟 고객:**
  1. 미국·유럽 자취생 / 대학 기숙사 / 신혼부부 (구독 피로도가 높아 **1회성 9.99달러 크레딧 팩** 선호)
  2. 에어비앤비 호스트 / 소규모 부동산 셀러 (숙소 썸네일 클릭률 상승 목적 — **19.99달러 팩** 선호)
- **차별화 포인트:**
  - 설치 없는 모바일 웹 (숏폼 프로필 링크 → 1클릭 체험 → 결제)
  - `Auto-Sweep (Reels Mode)` 내장 — Before/After 자동 스와이프 화면을 그대로 녹화해 틱톡/릴스 홍보 영상 제작 가능
  - DIY 예산 & 아마존 검색 체크리스트 (추후 Amazon Associates 제휴 태그만 붙이면 2차 수익 자동 발생)

---

## 2. 수익 모델 & 단위 경제성 (Unit Economics)
- **무료 체험:** 2회 무료 (워터마크 포함) → "내 방이 진짜 예뻐지네!" 경험 제공
- **Starter Pack:** 1회 결제 **\$9.99** (20회 HD 변환, 워터마크 제거, 다운로드 허용 — 1회당 \$0.50)
- **Host / Creator Pack:** 1회 결제 **\$19.99** (60회 HD 변환 + 상업적 사용)
- **예상 원가:** 이미지 변환 API 호출당 약 \$0.02 ~ \$0.05 (20회 기준 약 \$0.40 ~ \$1.00)
- **예상 매출총이익률:** 결제 수수료(약 5%)와 API 원가 제외 시 **85% 이상 초고마진**

---

## 3. 실제 서비스 오픈 4단계 체크리스트 (오늘~이번 주)

### ① 실제 AI 변환 활성화 (5분)
1. [Google AI Studio](https://aistudio.google.com/apikey)에서 `GEMINI_API_KEY` 발급
2. 프로젝트 루트에 `.env.local` 파일 생성 후 입력:
   ```env
   GEMINI_API_KEY=여기에_발급받은_키_입력
   GEMINI_IMAGE_MODEL=gemini-3.1-flash-image-preview
   ```
3. 서버 재시작 시 자동으로 `Demo Preview` → `Live Gemini AI` 모드로 전환됩니다.

### ② 글로벌 결제 연동 (한국 거주자용, 20분)
- **Polar.sh** 또는 **Lemon Squeezy** 가입 → 상품 2개 생성 (`Starter Pack $9.99`, `Host Pack $19.99`)
- 발급된 Checkout URL을 `.env.local`의 `NEXT_PUBLIC_CHECKOUT_URL`에 입력
- *(초기 검증 단계에서는 수동/웹훅으로 크레딧 지급, 첫 유료 결제 5건 이상 발생 시 Supabase 로그인 + Polar Webhook 자동 충전을 연결합니다.)*

### ③ 무료 글로벌 배포 (10분)
1. GitHub에 `roomflip-ai` 저장소 Push
2. [Vercel](https://vercel.com)에서 저장소 Import (무료 Hobby 플랜)
3. Vercel 환경변수(Environment Variables)에 `GEMINI_API_KEY`, `NEXT_PUBLIC_CHECKOUT_URL` 등록 후 Deploy
4. 반응 확인 후 도메인 연결 (예: `roomflip.ai` 또는 `flipmyroom.app` 등 연 1.5~2만 원)

---

## 4. C트랙: 얼굴 노출 없는 7초 바이럴 숏폼 공식

1. **소스 준비:** 본인 방 또는 ChatGPT로 생성한 "지저분한 원룸/자취방 Before 사진" 10장 확보
2. **변환 및 녹화:** RoomFlip AI에서 `Japandi`, `Cozy Cyber Gaming`, `Boutique Hotel`로 변환 후 **`Auto-Sweep (Reels Mode)`** 켜고 스마트폰 화면 7초 녹화
3. **3초 후킹 자막(영어):**
   - *"I hated my $900 tiny studio until I tried this..."*
   - *"Turning my messy dorm into a $400 Japandi room in 15 seconds"*
   - *"POV: You uploaded 1 photo of your boring bedroom"*
4. **GPT-6.3 Astra & Claude 분업:**
   - **GPT-6.3 Astra:** 터진 해외 인테리어 틱톡 영상을 통째로 업로드해 초 단위 컷 전환·BGM 비트 분석 요청
   - **Claude:** `r/malelivingspace`, `r/femalelivingspace`, `r/InteriorDesign`, `r/SideProject`용 광고 티 안 나는 진정성 있는 스토리 글 작성
5. **14일 검증 기준:**
   - 매일 숏폼 1~2개 + 커뮤니티 1개 게시
   - 2주 내 유료 결제 1건 이상 발생 시 → Supabase DB/Webhook 결제 자동화 + 플레이스토어/앱스토어 패키징 착수
   - 2주 내 반응·결제 전무 시 → 즉시 2호 제품으로 피벗!
