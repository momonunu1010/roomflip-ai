# RoomFlip AI — 실서비스 배포 & 첫 달러 매출 실행 키트

---

## 1. Vercel 5분 무료 글로벌 배포 가이드

1. **GitHub 업로드:**
   - GitHub에서 새 저장소(`roomflip-ai`, Private 또는 Public)를 생성합니다.
   - PowerShell에서 아래 명령으로 업로드합니다:
     ```powershell
     cd C:\Users\think\.gemini\antigravity\scratch\roomflip-ai
     git add .
     git commit -m "Launch RoomFlip AI MVP"
     git branch -M main
     git remote add origin https://github.com/본인아이디/roomflip-ai.git
     git push -u origin main
     ```
   - *(`.env.local`은 `.gitignore`에 포함되어 있어 API 키는 절대 GitHub에 올라가지 않습니다.)*

2. **Vercel 연결 및 환경변수 입력:**
   - [Vercel](https://vercel.com) 로그인 → **Add New Project** → `roomflip-ai` 선택
   - **Environment Variables**에 아래 값을 입력한 뒤 **Deploy** 클릭:

   | 변수명 | 권장 입력값 | 설명 |
   | :--- | :--- | :--- |
   | `GEMINI_API_KEY` | 발급받은 `AIza...` 키 | 실제 이미지 변환 + 비전 쇼핑 분석 |
   | `GEMINI_IMAGE_MODEL` | `gemini-3.1-flash-image-preview` | 이미지 생성 모델 |
   | `GEMINI_VISION_MODEL` | `gemini-3-flash-preview` | 10~16개 실물 상품 추출 비전 모델 |
   | `FREE_DAILY_LIMIT` | `2` | IP당 무료 체험 횟수, 매일 UTC 자정에 초기화 (비용 보호) |
   | `MAX_DAILY_GLOBAL_FLIPS` | `250` | 하루 전체 AI 작업 상한 (별도로 각 제공사 이용 한도 설정) |
   | `SESSION_SECRET` | 아무 32자 이상 랜덤 문자열 | 유료 패스 쿠키 위변조 방지 서명 키 |
   | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis 연결 정보 | 유료 출시 전 필수. 크레딧, 사용한 키, 한도 공유 |
   | `VIP_PASS_CODES` | `CODE:credits:maxUses` 형식 | 12자 이상 무작위 코드만 사용. 이전 공개 코드는 폐기 |
   | `NEXT_PUBLIC_CHECKOUT_URL` | Lemon Squeezy / Polar \$9.99 링크 | Starter 20크레딧 결제 링크 |
   | `NEXT_PUBLIC_CREATOR_CHECKOUT_URL` | Lemon Squeezy / Polar \$19.99 링크 | Host/Creator 60크레딧 결제 링크 |

   > **주의:** Vercel 환경변수에는 `DEV_UNLIMITED=true`를 **절대 넣지 마세요!** (로컬 테스트 전용입니다.)

---

## 2. 한국에서 15분 만에 달러 결제 받기 (Lemon Squeezy 추천)

Lemon Squeezy 사용 시 `LEMONSQUEEZY_STORE_ID`와 `LEMONSQUEEZY_PRODUCT_IDS`(쉼표로 구분한 상품 ID)를 설정하세요. Polar 사용 시 `POLAR_ORGANIZATION_ID`를 설정하세요. 두 경우 모두 위의 Redis 연결 정보와 서명 키가 필요합니다.

1. [Lemon Squeezy](https://www.lemonsqueezy.com) 가입 및 스토어 신청
2. 상품 2개 등록 (둘 다 **Generate License Keys** 옵션 켜기):
   - **Starter Flip Pack — \$9.99** (One-time, 이름에 `20` 포함)
   - **Airbnb Host / Creator Pack — \$19.99** (One-time, 이름에 `60` 또는 `Host` 포함)
3. 결제 완료 영수증 메시지에 한 줄 추가:
   > *"Copy your License Key above and paste it inside RoomFlip AI → Unlock HD Room Flips to activate your credits immediately!"*
4. 발급된 두 Checkout URL을 Vercel의 `NEXT_PUBLIC_CHECKOUT_URL`, `NEXT_PUBLIC_CREATOR_CHECKOUT_URL`에 넣고 Redeploy하면 **즉시 전 세계 카드/Apple Pay 결제 가능!**

---

## 3. 오늘 바로 올리는 7초 바이럴 숏폼 대본 5선 (TikTok / Reels / Shorts)

**촬영법 (얼굴 노출 0%, 5분 컷):**
- RoomFlip AI에서 극단적으로 지저분하거나 밋밋한 방 사진 → 변환 후 **`Auto-Sweep (Reels Mode)`** 켜고 9:16 세로 화면 7초 녹화
- 아래 영어 자막 1줄 + 트렌딩 Lo-Fi / 앰비언트 BGM 얹어서 업로드, 프로필 링크에 Vercel URL 연결!

1. **극단적 더러운 방 반전 (가장 높은 조회수):**
   - Hook (0~2초): *"I uploaded the messiest studio room I could find..."*
   - Reveal (2~7초): 슬라이더 5성급 호텔로 쫙 열기 → *"AI redesigned it AND listed every single Amazon item to recreate it."*
2. **자취생 저예산 공감형:**
   - Hook (0~2초): *"POV: You hate your \$900 tiny apartment but can't afford a designer"*
   - Reveal (2~7초): Japandi 변환 + 아래 쇼핑 리스트 살짝 스크롤 → *"Link in bio — 2 free flips."*
3. **채팅 수정 기능 어필형 (차별화 최강):**
   - Hook (0~2초): *"Me arguing with AI to fix my boring bedroom..."*
   - Reveal (2~7초): 채팅 입력 화면(*"Add warm moody lighting + big plant"*) → `v1 → v2` 즉시 변화 보여주기
4. **에어비앤비 호스트 / 고단가 타겟형:**
   - Hook (0~2초): *"How to double your Airbnb clicks without hiring a stager"*
   - Reveal (2~7초): 밋밋한 방 → `Airbnb Pro` 변환 + DIY 체크리스트 공개
5. **게이밍 룸 남초/Z세대 바이럴형:**
   - Hook (0~2초): *"Turning my depressing desk corner into a dream gaming setup in 15s"*
   - Reveal (2~7초): `Gaming` 스타일 슬라이더 + LED/우드슬랫 쇼핑 리스트

---

## 4. Reddit & X(트위터) 첫 배포 문구 (광고 티 없이 반응 얻는 포맷)

### Reddit (`r/SideProject`, `r/InteriorDesign`, `r/malelivingspace`)
- **Title:** `I built a free web tool that flips 1 photo of your messy room into a designer space AND extracts the exact items to recreate it`
- **Body:**
  > I kept seeing interior makeover videos online and wondered what my own tiny cluttered studio would look like if I actually fixed the lighting and furniture — without paying a designer or downloading sketchy apps.
  >
  > So I built **RoomFlip AI** (mobile web, no signup needed):
  > 1. Upload 1 smartphone photo of your room
  > 2. Pick a preset (Japandi, Cozy Gaming, Boutique Hotel, etc.) or chat your exact custom concept
  > 3. Drag the Before/After slider, tweak details via AI chat, and get a full Vision-detected shopping checklist (Amazon/IKEA links + 80/20 budget tip)
  >
  > You get 2 free flips right in the browser. Would genuinely love brutal feedback on the redesign quality and whether the detected shopping list actually matches your room!
  > Link: [YOUR_VERCEL_URL]

### X (Build in Public 1호 트윗)
> Just shipped my first solo AI web app in 1 day 🚀
>
> Upload 1 photo of a messy room → 15 seconds later you get a photorealistic makeover + an AI Vision checklist of every exact lamp, curtain, rug & desk needed to recreate it.
>
> Built with Next.js + Gemini 3.1 Image + Gemini 3 Flash Vision.
> Try 2 free flips here (no login): [YOUR_VERCEL_URL]
> *(방금 녹화하신 8초 Before/After 슬라이더 영상 첨부!)*
