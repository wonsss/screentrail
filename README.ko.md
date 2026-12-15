# Screentrail

**앱의 모든 화면과, 어느 버튼이 어디로 이어지는지 한눈에 봅니다.**

Screentrail은 Claude Code, Codex, Cursor 같은 코딩 에이전트용 스킬입니다. 웹·모바일 앱의 실제 화면을 찍고, 사람들이 누르는 버튼으로 화면을 잇고, 코드가 바뀌면 바뀐 화면만 다시 찍어 지도를 맞춥니다.

**[데모 열기](https://wonsss.github.io/screentrail/)** · [English](README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/route-dark.jpg">
  <img alt="홈에서 예약 완료까지 가장 짧은 길. 화면마다 누를 버튼에 번호가 붙어 있다" src="docs/route-light.jpg">
</picture>

## 설치

**Claude Code**

```
/plugin marketplace add wonsss/screentrail
/plugin install screentrail@screentrail
```

**Codex, Cursor 등**

```bash
npx skills add wonsss/screentrail
```

설치한 뒤 에이전트에게 편하게 말하면 됩니다.

> 이 앱의 화면 지도를 만들어 줘.

코드를 고친 뒤에는 이렇게 말합니다.

> 화면 지도를 갱신해 줘.

Node 20 이상과 Chrome, Edge, Brave, Chromium 중 하나가 필요합니다. npm 의존성은 없습니다.

## 할 수 있는 일

- **실제 화면.** 실행 중인 앱을 브라우저, iOS 시뮬레이터, Android 기기에서 찍습니다.
- **선만이 아니라 버튼까지.** 화면에서 나가는 길마다 캡처 위에 번호를 붙입니다.
- **여기까지 가는 길.** 화면을 고르면 홈에서 가장 적게 눌러 가는 순서를 보여 줍니다.
- **앱과 웹을 나란히.** 앱 안에서 웹 페이지로 열리는 화면은 같은 웹 화면과 짝지어 보여 줍니다.
- **바뀐 곳만 갱신.** 부품 하나를 고치면 그 부품을 쓰는 화면을 찾아 그것만 다시 찍습니다. 새 화면, 지워진 파일, 들어가는 길이 없는 화면도 알려 줍니다.
- **고칠 곳을 짚어서 요청.** 그림 속 버튼에 댓글을 남기면 Claude가 어느 화면의 어느 버튼인지 압니다. [쓰는 법](#그림을-짚어-수정-요청하기)
- **파일 하나로 공유.** `export`가 어디서나 열리는 HTML 한 장을 만듭니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screen-dark.jpg">
  <img alt="고른 화면의 버튼 번호와 각 버튼이 이어지는 화면" src="docs/screen-light.jpg">
</picture>

## 그림을 짚어 수정 요청하기

Claude 아티팩트에 들어 있는 댓글 기능을 쓰므로, 아티팩트를 쓸 수 있는 Claude가 필요합니다. 나머지 기능은 어느 에이전트에서나 됩니다.

1. *화면 지도를 댓글 달 수 있게 비공개 아티팩트로 올려 줘*라고 말합니다. Claude가 캡처에 개인정보가 있는지 확인하고, 올리기 전에 물어봅니다.
2. 지도에서 화면을 고르고, 위쪽 댓글 버튼을 켠 뒤 고칠 곳을 클릭합니다. Mac에서는 Option 키를 누른 채 클릭해도 됩니다.
3. "더 크게"처럼 원하는 것을 쓰고 Claude에게 보냅니다.

Claude는 위치를 `web.home: link Find a class`처럼 받습니다. `screens.json`에서 그 화면의 소스 파일을 찾아 거기서 시작합니다.

이름은 브라우저로 찍은 캡처에서 나옵니다. 시뮬레이터와 기기에서는 지도에 위치가 적힌 버튼만 이름이 있습니다. 0.1.0에서 만든 지도는 먼저 다시 찍어야 합니다.

## 이럴 때 유용합니다

- 오랜만에 프로젝트로 돌아와 무엇이 있었는지 떠올릴 때
- 화면을 옮기거나 없애기 전에 어디서 들어오는지 확인할 때
- 디자이너, 고객, 새 동료에게 계정 없이 제품 전체를 보여 줄 때
- 찾기 어렵거나 아예 들어갈 수 없는 화면이 있는지 의심될 때

사람이 보는 화면을 다루며, 코드 구조는 다루지 않습니다. 하위 시스템·파일·API가 궁금하면 [Floorplan](https://github.com/haydenschmitty/floorplan) 같은 코드 지도를 함께 쓰면 좋습니다.

## 동작 방식

1. **찾기.** 스크립트가 소스에서 경로와 링크를 읽어 `screentrail/screens.json` 초안을 씁니다.
2. **이름 붙이기.** 에이전트가 코드를 읽고 이용자가 아는 이름을 붙이고, 틀린 것을 지웁니다.
3. **찍기.** 화면을 하나씩 열어 찍습니다. 브라우저에서는 버튼이 향하는 주소로 위치를 찾고, 보이는 버튼·링크·제목·글자의 이름도 저장합니다. 입력칸에 쓴 글은 이름으로 저장하지 않습니다.
4. **만들기.** 모두 HTML 한 장이 됩니다.

`screens.json`은 커밋하므로 화면 이동이 바뀌면 코드 리뷰에서 보입니다. 캡처에는 개인정보가 보일 수 있어 git에서 제외합니다.

### 스스로 찾는 화면

Next.js(app·pages), React Router, Remix, Vue Router, Nuxt, SvelteKit, Astro, Expo Router, React Navigation, 일반 HTML을 읽고, 모노레포의 여러 앱도 구분합니다. 그 밖의 프로젝트는 에이전트가 목록을 직접 쓰면 되고, 찍기와 지도는 똑같이 동작합니다.

### 손이 가는 부분

- 코드를 실행하지 않고 글자만 읽으므로, 실행 중에 만들어지는 링크는 놓칠 수 있습니다. 그래서 에이전트가 초안을 확인합니다.
- 시뮬레이터와 기기에서는 에이전트가 캡처를 보고 버튼 위치를 어림합니다.
- 로그인이 필요한 화면은 별도 브라우저 창에서 직접 로그인합니다. 로그인 상태는 `logout`을 실행할 때까지 내 컴퓨터의 저장소 바깥에만 남습니다.

## 에이전트 없이 쓰기

```bash
git clone https://github.com/wonsss/screentrail
cd your-project
node ../screentrail/skills/screentrail/scripts/screentrail.mjs scan --write
```

명령 없이 실행하면 전체 목록이 나옵니다. 파일 형식은 [schema.md](skills/screentrail/references/schema.md), 캡처 설정은 [capture.md](skills/screentrail/references/capture.md)에 있습니다(영어).

## 개인정보

스크립트는 어디에도 아무것도 보내지 않습니다. 계정도 사용 통계 수집도 없습니다. 지도는 직접 공유하거나 에이전트에게 올려 달라고 할 때만 컴퓨터 밖으로 나갑니다. 설정한 주소만 열고, 찍는 동안 널리 쓰는 분석 서비스를 막아 방문자 수에 잡히지 않게 합니다. 공유하기 전에 캡처를 훑어보고, 뺄 화면은 `export --without <id>`로 빼세요.

## 기여

[CONTRIBUTING.md](CONTRIBUTING.md)를 참고하세요. [MIT](LICENSE) 라이선스입니다. 데모의 Kiln Street는 가상의 가게입니다.
