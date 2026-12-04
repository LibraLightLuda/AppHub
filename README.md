# 앱 허브

[웹에서 열기](https://libralightluda.github.io/AppHub/) · [Android APK](https://github.com/LibraLightLuda/AppHub/releases/latest)

기본 계정 `LibraLightLuda`의 공개 저장소에서 Android APK와 웹 서비스를 찾아 한곳에 표시합니다. 앱과 웹에서 GitHub 사용자 이름 또는 프로필 주소를 추가하고 계정별로 목록을 조회할 수 있습니다. 계정과 캐시는 사용 중인 앱 또는 브라우저에 저장됩니다.

## 사용하기

- **웹 서비스**의 **웹 열기** 버튼은 서비스 주소를 엽니다.
- **Android 앱**은 GitHub의 정식 릴리스에 첨부된 APK로 설치합니다. Android 버전에서는 설치된 앱을 열거나, 최신 APK를 내려받고 Android 설치 화면에서 업데이트를 확인할 수 있습니다. 첫 설치에는 설정에서 앱 허브의 **이 출처 허용**을 켜야 할 수 있습니다.
- 웹 버전의 **최신 APK 받기**는 다운로드 링크입니다. Android 기기에서 다운로드한 파일을 열어 설치하거나 업데이트하세요.
- **계정 관리**에서 GitHub 계정을 추가하고 전환하거나 삭제합니다. 기본 계정은 항상 선택할 수 있습니다.

## 공개 배포 찾기

GitHub REST API에서 공개 저장소를 페이지 단위로 조회합니다. 웹 서비스는 저장소의 웹사이트 주소 또는 GitHub Pages 설정으로 찾습니다. 기본 계정에서 별도 배포 주소를 쓰는 서비스에는 확인한 주소를 적용합니다. APK가 첨부된 최신 정식 릴리스에서 설치 파일을 가져옵니다. 최신 정식 릴리스에 APK가 없으면 이전 정식 릴리스에서 찾습니다. Android 관련 토픽으로 확인한 프로젝트는 APK가 없어도 표시합니다. 외부 웹 주소와 APK를 자동으로 찾을 수 있도록 저장소에 홈페이지를 지정하고 공개 릴리스에 APK를 첨부하세요.

GitHub의 익명 API 한도에 걸리면 확인한 항목을 보관하고 새로고침할 때 남은 저장소부터 확인합니다. 기본 목록은 앱에 포함되며, 웹 배포 시 GitHub Actions에서도 갱신합니다. 다른 계정의 앱은 해당 APK를 처음 확인한 뒤 설치 상태를 표시할 수 있습니다. APK의 파일 크기와 제공된 SHA-256을 확인하고, 설치와 서명 호환성 확인은 Android가 처리합니다.

## 빌드

`npm test`로 카탈로그 검사를 실행합니다. `web/`을 정적 HTTP 서버에 올리면 웹 버전이 실행됩니다. Node.js 22 이상에서 `npm run catalog`로 기본 목록을 갱신합니다. `GH_TOKEN`은 목록을 생성하는 개발 및 GitHub Actions 환경에서만 선택적으로 사용합니다. 배포된 앱과 사이트는 로그인 없이 동작합니다.

Android는 JDK 17과 Android SDK 36이 필요합니다. `android/`에서 `./gradlew :app:assembleRelease`를 실행합니다. Windows에서는 `gradlew.bat :app:assembleRelease`를 사용하세요. 업데이트 가능한 APK를 배포하려면 이전 릴리스와 같은 키로 서명하고 `versionCode`를 올립니다.
