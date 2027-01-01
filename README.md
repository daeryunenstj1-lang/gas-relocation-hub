# 이설공사 공정관리 통합 허브 (`gas-relocation-hub`)

> **100% 가상 샘플 데이터**로 구성된 객체지향(OOP) 기반 이설공사 공정·문서·공사비 통합 웹앱 저장소입니다.  
> 6개 기능 블록을 독립 모듈로 나누어 하나씩 완성하고 합치는 구조로 개발합니다.

## 라이브 웹앱 (GitHub Pages)
- 접속 주소: `https://daeryunenstj1-lang.github.io/gas-relocation-hub/`
- 스마트폰 브라우저에서 **홈 화면에 추가**하면 앱처럼 바로 열 수 있습니다. (`docs/manifest.json`)

## 폴더 구조

```text
gas-relocation-hub/
├── docs/                       # GitHub Pages 배포용 웹앱 (UI + 브라우저 OOP 엔진)
│   ├── index.html              # 엑셀형 공정관리 UI (Google Stitch UI 교체 가능)
│   ├── js/project-block.js     # 1번 블록 브라우저 OOP 엔진 (UI와 완전 분리)
│   └── manifest.json           # 모바일 앱 설치(PWA) 설정
├── modules/
│   └── project/                # 1번 블록 Python OOP 모듈 (models, board, exporter, repository)
├── tests/
│   └── test_block1_project.py  # 1번 블록 단위 테스트
├── db/
│   └── oracle_schema.sql       # Oracle DB 테이블 설계 SQL
└── server/                     # 로컬 실행용 API 서버 (외부 설치 0개)
```

## 테스트 실행

```bash
python3 -m unittest discover -s tests -v
```

## Google Stitch로 UI 교체하는 방법
1. `docs/js/project-block.js` 의 객체(`Project`, `ProjectBoard`, `ProjectExporter`)는 그대로 유지합니다.
2. Google Stitch(`stitch.withgoogle.com`)에서 원하는 화면을 디자인해 HTML/CSS로 내보냅니다.
3. 디자인 결과물을 `docs/index.html` 에 적용하고 `git push` 하면 라이브 웹앱에 자동 반영됩니다.
