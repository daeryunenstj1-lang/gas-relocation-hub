-- =============================================================================
-- 공급시설 이설공사 통합시스템 - Oracle DB 기본 테이블 설계 (1차)
-- 대상: 사내 웹서버 + Oracle DB (외부 클라우드 통신 0건)
-- 원칙:
--   1. 직렬형 수기 전달 → 중앙 허브형 단일 DB 구조
--   2. 원본 파일은 1곳에만 저장하고, 태그(공사ID + 공종코드)로 2차원 조회
--   3. 사외 데이터 이동 및 협의 기록은 변경/삭제 불가 감사 로그로 보관
-- =============================================================================

-- 1. 공사 목록 (수탁 · 비수탁 · 보수 통합)
CREATE TABLE PRJ_MASTER (
    PROJECT_ID       VARCHAR2(30)   PRIMARY KEY,
    MAJOR_GROUP      VARCHAR2(100)  NOT NULL,       -- 대구분 (예: 2. 서울(대규모))
    MINOR_GROUP      VARCHAR2(200)  NOT NULL,       -- 소구분 (예: 1) 샘플 A구역 정비사업)
    PROJECT_NAME     VARCHAR2(300)  NOT NULL,       -- 공사명
    PROJECT_CODE     VARCHAR2(50),                  -- 통합공사관리 공사코드
    COST_TYPE        VARCHAR2(20)   DEFAULT '수탁'  -- 수탁 / 비수탁 / 보수
                     CHECK (COST_TYPE IN ('수탁', '비수탁', '보수')),
    REGION           VARCHAR2(20)   DEFAULT '서울'  -- 서울 / 경기
                     CHECK (REGION IN ('서울', '경기')),
    STATUS           VARCHAR2(30)   DEFAULT '접수'  -- 접수 / 공사계획 / 공사준비 / 공사진행 / 공사완료 / 보고완료 / 공사정산
                     CHECK (STATUS IN ('접수', '공사계획', '공사준비', '공사진행', '공사완료', '보고완료', '공사정산')),
    SORT_ORDER       NUMBER(10)     DEFAULT 0,
    RECV_DATE        DATE,
    END_DATE         DATE,
    SUMMARY          VARCHAR2(1000),
    CREATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP,
    UPDATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP
);

-- 2. 공정/폴더 양식 (현업이 자유롭게 추가·수정·순서 변경 가능)
CREATE TABLE PROC_TEMPLATE (
    STAGE_ID         VARCHAR2(50)   PRIMARY KEY,
    STAGE_GROUP      VARCHAR2(50)   NOT NULL,       -- 품의 / 인허가 / 서류 / 공사
    STAGE_LABEL      VARCHAR2(150)  NOT NULL,
    SORT_ORDER       NUMBER(10)     DEFAULT 0,
    DEFAULT_SCOPE    VARCHAR2(20)   DEFAULT 'SHARED'
                     CHECK (DEFAULT_SCOPE IN ('INTERNAL', 'SHARED')),
    IS_ACTIVE        CHAR(1)        DEFAULT 'Y' CHECK (IS_ACTIVE IN ('Y', 'N'))
);

-- 3. 공사별 공정 진행현황 및 배관·연결 차수 일정 (1층 실시간 공유 공정판)
CREATE TABLE PRJ_PROGRESS (
    PROGRESS_ID      VARCHAR2(60)   PRIMARY KEY,
    PROJECT_ID       VARCHAR2(30)   NOT NULL REFERENCES PRJ_MASTER(PROJECT_ID),
    FIELD_KEY        VARCHAR2(50)   NOT NULL,       -- 예: p_doc, l_app, d_des, pipe_1, conn_1
    FIELD_VALUE      VARCHAR2(100),                 -- 예: 요청 / 진행 / 완료 / 주·예정 / 야/신청 / 주/확정
    START_DATE       DATE,                          -- 배관/연결 차수 시작일
    END_DATE         DATE,                          -- 배관/연결 차수 종료일
    WORK_TYPE        VARCHAR2(30),                  -- 주·예정 / 야·예정 / 주/신청 / 야/신청 / 주/확정 / 야/확정 / 완료
    UPDATED_BY       VARCHAR2(100),
    UPDATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP,
    CONSTRAINT UQ_PRJ_PROGRESS UNIQUE (PROJECT_ID, FIELD_KEY)
);

-- 4. 2차원 파일·문서 관리 (원본 1곳 저장 + 공사별/공종별 양방향 조회)
CREATE TABLE FILE_NODE (
    FILE_ID          VARCHAR2(40)   PRIMARY KEY,
    PROJECT_ID       VARCHAR2(30)   NOT NULL REFERENCES PRJ_MASTER(PROJECT_ID),
    STAGE_ID         VARCHAR2(50)   NOT NULL REFERENCES PROC_TEMPLATE(STAGE_ID),
    FILE_NAME        VARCHAR2(300)  NOT NULL,
    FILE_EXT         VARCHAR2(20)   NOT NULL,
    FILE_SIZE_BYTES  NUMBER(15)     DEFAULT 0,
    STORAGE_PATH     VARCHAR2(500)  NOT NULL,       -- 사내 파일서버/NAS 단일 원본 경로
    SCOPE_TYPE       VARCHAR2(20)   DEFAULT 'INTERNAL'
                     CHECK (SCOPE_TYPE IN ('INTERNAL', 'SHARED')), -- 사내용(차단) / 사외공유 가능(초록)
    VERSION_NO       NUMBER(5)      DEFAULT 1,
    UPLOADED_BY      VARCHAR2(100)  NOT NULL,
    UPLOADED_AT      TIMESTAMP      DEFAULT SYSTIMESTAMP
);

-- 5. 사외 데이터 이동 및 협의 기록 (2층 자동 보안 통로 감사 로그 · 삭제 금지)
CREATE TABLE TRANSFER_LOG (
    LOG_ID           VARCHAR2(40)   PRIMARY KEY,
    EVENT_AT         TIMESTAMP      DEFAULT SYSTIMESTAMP,
    DIRECTION        VARCHAR2(30)   NOT NULL,       -- 실시간 공유 / 사내→사외 / 사외→사내
    PROJECT_ID       VARCHAR2(30),
    PROJECT_NAME     VARCHAR2(300),
    ITEM_DESC        VARCHAR2(1000) NOT NULL,
    TARGET_PARTY     VARCHAR2(200),
    RESULT_CODE      VARCHAR2(20)   NOT NULL
                     CHECK (RESULT_CODE IN ('AUTO_PASS', 'AUTO_BLOCK', 'SHARE_LOG')),
    REASON           VARCHAR2(500),
    ACTOR            VARCHAR2(100)  NOT NULL
);

-- 6. 공사비 내역 (수탁 · 비수탁 · 보수 / 초기설계 · 설계변경 · 준공정산)
CREATE TABLE COST_ITEM (
    COST_ID          VARCHAR2(40)   PRIMARY KEY,
    PROJECT_ID       VARCHAR2(30)   NOT NULL REFERENCES PRJ_MASTER(PROJECT_ID),
    VERSION_NAME     VARCHAR2(50)   NOT NULL,       -- 초기설계 / 설계변경1 / 준공정산
    COST_CATEGORY    VARCHAR2(30)   NOT NULL,       -- 자재비 / 노무비 / 경비
    ITEM_NAME        VARCHAR2(300)  NOT NULL,
    SPEC             VARCHAR2(150),
    UNIT             VARCHAR2(30),
    QTY              NUMBER(15, 3)  DEFAULT 0,
    UNIT_PRICE       NUMBER(18, 2)  DEFAULT 0,
    AMOUNT           NUMBER(18, 2)  GENERATED ALWAYS AS (QTY * UNIT_PRICE) VIRTUAL,
    UPDATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP
);

-- 7. 관계자 및 공사·공종 메모 (최소 개인정보 · 협의 이력 · @언급)
CREATE TABLE STAKEHOLDER_MEMO (
    MEMO_ID          VARCHAR2(40)   PRIMARY KEY,
    PROJECT_ID       VARCHAR2(30)   REFERENCES PRJ_MASTER(PROJECT_ID),
    STAGE_ID         VARCHAR2(50),                  -- NULL이면 공사 전체 스토리
    SCOPE_TYPE       VARCHAR2(20)   DEFAULT 'INTERNAL'
                     CHECK (SCOPE_TYPE IN ('INTERNAL', 'SHARED')),
    AUTHOR           VARCHAR2(100)  NOT NULL,
    MENTIONS         VARCHAR2(300),                 -- @언급 대상
    CONTENT          VARCHAR2(2000) NOT NULL,
    CREATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP
);

-- 8. 준공·안전 서류 확인 체크리스트 (법률 안전 표현: 확인/협의/보완 요청)
CREATE TABLE DOC_REVIEW_ITEM (
    REVIEW_ID        VARCHAR2(40)   PRIMARY KEY,
    PROJECT_ID       VARCHAR2(30)   NOT NULL REFERENCES PRJ_MASTER(PROJECT_ID),
    STAGE_ID         VARCHAR2(50)   NOT NULL,
    DOC_NAME         VARCHAR2(200)  NOT NULL,
    IS_REQUIRED      CHAR(1)        DEFAULT 'Y' CHECK (IS_REQUIRED IN ('Y', 'N')),
    REVIEW_STATUS    VARCHAR2(30)   DEFAULT '누락'
                     CHECK (REVIEW_STATUS IN ('누락', '검토중', '보완필요', '적합')),
    REVIEW_NOTE      VARCHAR2(500),
    UPDATED_AT       TIMESTAMP      DEFAULT SYSTIMESTAMP
);

-- 조회 성능용 인덱스
CREATE INDEX IDX_PRJ_PROGRESS_PID ON PRJ_PROGRESS(PROJECT_ID);
CREATE INDEX IDX_FILE_NODE_PID ON FILE_NODE(PROJECT_ID);
CREATE INDEX IDX_FILE_NODE_SID ON FILE_NODE(STAGE_ID);
CREATE INDEX IDX_TRANSFER_LOG_AT ON TRANSFER_LOG(EVENT_AT);
CREATE INDEX IDX_COST_ITEM_PID_VER ON COST_ITEM(PROJECT_ID, VERSION_NAME);
CREATE INDEX IDX_MEMO_PID ON STAKEHOLDER_MEMO(PROJECT_ID);
