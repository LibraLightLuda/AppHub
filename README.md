# 앱 허브

[웹에서 열기](https://libralightluda.github.io/AppHub/) · [Android APK](https://github.com/LibraLightLuda/AppHub/releases/latest)

기본 계정 `LibraLightLuda`의 공개 저장소에서 Android APK와 웹 서비스를 찾아 한곳에 표시합니다. 앱과 웹에서 GitHub 사용자 이름 또는 프로필 주소를 추가하고 계정별로 목록을 조회할 수 있습니다. 계정과 캐시는 사용 중인 앱 또는 브라우저에 저장됩니다.

## 사용하기

- **웹 서비스**의 **웹 열기** 버튼은 서비스 주소를 엽니다.
- Android 앱의 첫 화면에 있는 **허브 웹 열기**를 누르면 앱 허브의 웹 버전이 브라우저에서 열립니다. 기본 계정의 **웹 서비스** 목록에서도 앱 허브 카드를 통해 열 수 있습니다.
- **Android 앱**은 GitHub의 정식 릴리스에 첨부된 APK로 설치합니다. Android 버전에서는 설치된 앱을 열거나, 최신 APK를 내려받고 Android 설치 화면에서 업데이트를 확인할 수 있습니다. 첫 설치에는 설정에서 앱 허브의 **이 출처 허용**을 켜야 할 수 있습니다.
- 설치된 일반 앱에서 **앱 삭제**를 누르면 Android 삭제 확인 화면이 열립니다.
- 웹 버전의 **최신 APK 받기**는 다운로드 링크입니다. Android 기기에서 다운로드한 파일을 열어 설치하거나 업데이트하세요.
- **계정 관리**에서 GitHub 계정을 추가하고 전환하거나 삭제합니다. 기본 계정은 항상 선택할 수 있습니다.
- **전체**에서는 두 플랫폼을 합쳐 최근 업데이트순으로 표시합니다. 카드의 작은 날짜에는 Android의 APK 릴리스 게시일이나 저장소의 최근 푸시 날짜가 표시됩니다.
- 같은 저장소에서 Android 앱과 웹을 제공하면 한 카드에서 두 버전을 열 수 있습니다. 저장소가 달라도 같은 계정의 Android 앱 하나와 웹 서비스가 동일한 서비스 주소를 사용하면 함께 표시합니다. 카드의 **주소 복사**로 각 GitHub 저장소 주소를 복사할 수 있습니다.
- 앱이나 웹을 열면 최신 목록을 확인합니다. 화면이 열린 동안 30분 간격으로 다시 확인하며, 다른 화면에서 돌아왔을 때도 마지막 확인 시각에 따라 갱신합니다. Android에서는 다른 계정을 보는 중에도 앱 허브 자체의 새 버전을 확인합니다. GitHub API가 일시 제한되면 기본 계정과 허브 버전은 GitHub Pages의 공개 카탈로그로 확인합니다.

## Android 권한과 데이터

- **인터넷** 권한으로 GitHub의 공개 저장소·릴리스 목록과 사용자가 선택한 APK를 가져옵니다. 웹 서비스는 외부 브라우저에서 열립니다.
- **알 수 없는 앱 설치** 권한은 허브에서 선택한 APK를 Android 설치 화면으로 넘길 때 사용합니다. 설치는 사용자가 시스템 화면에서 확인합니다.
- **앱 삭제 요청** 권한은 사용자가 선택한 앱의 Android 삭제 확인 화면을 열 때 사용합니다.
- 추가한 계정 이름과 카탈로그, 앱 실행·업데이트 상태를 확인하기 위한 APK 패키지 이름과 버전 정보는 기기에 저장합니다. 연락처, 사진, 위치, 마이크 접근 권한과 사용자 데이터를 전송하는 별도 서버가 없습니다.

## 공개 배포 찾기

GitHub REST API에서 공개 저장소를 페이지 단위로 조회합니다. 웹 서비스는 저장소의 웹사이트 주소 또는 GitHub Pages 설정으로 찾습니다. 기본 계정에서 별도 배포 주소를 쓰는 서비스에는 확인한 주소를 적용합니다. APK가 첨부된 최신 정식 릴리스에서 설치 파일을 가져옵니다. 최신 정식 릴리스에 APK가 없으면 이전 정식 릴리스에서 찾습니다. Android 관련 토픽으로 확인한 프로젝트는 APK가 없어도 표시합니다. 외부 웹 주소와 APK를 자동으로 찾을 수 있도록 저장소에 홈페이지를 지정하고 공개 릴리스에 APK를 첨부하세요.

GitHub의 익명 API 한도에 걸리면 확인한 항목을 보관하고 새로고침할 때 남은 저장소부터 확인합니다. 기본 목록은 앱에 포함되며, 웹 배포 시 GitHub Actions에서도 갱신합니다. 다른 계정의 앱은 해당 APK를 처음 확인한 뒤 설치 상태를 표시할 수 있습니다. APK의 파일 크기와 제공된 SHA-256을 확인하고, 설치와 서명 호환성 확인은 Android가 처리합니다.

## 빌드

`npm test`로 카탈로그 검사를 실행합니다. `web/`을 정적 HTTP 서버에 올리면 웹 버전이 실행됩니다. Node.js 22 이상에서 `npm run catalog`로 기본 목록을 갱신합니다. `GH_TOKEN`은 목록을 생성하는 개발 및 GitHub Actions 환경에서만 선택적으로 사용합니다. 배포된 앱과 사이트는 로그인 없이 동작합니다.

Android는 JDK 17과 Android SDK 36이 필요합니다. `android/`에서 `./gradlew :app:assembleRelease`를 실행합니다. Windows에서는 `gradlew.bat :app:assembleRelease`를 사용하세요. 업데이트 가능한 APK를 배포하려면 이전 릴리스와 같은 키로 서명하고 `versionCode`를 올립니다.

## 디자인 및 라이선스

- Damir Sokolovsky의 디자인 절차를 적용했습니다. [unslop · CC BY 4.0](https://heydamir.design/unslop)
- Noto Sans KR은 원본을 한국어 UI용 WOFF2로 줄여 포함합니다. [Google Fonts 원본](https://github.com/google/fonts/tree/4efc2774c63917927efe769ca845def6bd6debae/ofl/notosanskr) · [SIL Open Font License](web/fonts/OFL.txt)
- 선 아이콘은 Lucide를 바탕으로 만들었습니다. [Lucide](https://lucide.dev/) · [아이콘 라이선스](web/icons.LICENSE)
