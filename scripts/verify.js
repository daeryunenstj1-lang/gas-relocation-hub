#!/usr/bin/env node
/**
 * My Glass App OS — 배포 전 정적 검증 게이트 (scripts/verify.js)
 *
 * 검증 항목:
 * 1. docs/ 내 모든 JS 파일 및 index.html 인라인 스크립트 문법 검사 (node --check)
 * 2. manifest.json / sw.js 필수 에셋 및 버전 일치 검사 (APP_VERSION === UI 배지 === CHANGELOG.md)
 * 3. index.html 인라인 onclick/onchange 핸들러 누락 검사
 * 4. UI 컬러 이모티콘 금지 검사 (SF 단색 라인 SVG 준수 확인)
 * 5. 공개 저장소 민감정보(실제 회사·인물·현장명) 혼입 차단 검사
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

function fail(msg) {
  console.error('❌ VERIFY FAILED:', msg);
  process.exit(1);
}

function ok(msg) {
  console.log('✅', msg);
}

// 1. JS 파일 문법 검사
const jsFiles = [
  'docs/js/glass-dock-kit.js',
  'docs/js/auth-session.js',
  'docs/js/gate-block.js',
  'docs/js/change-tracker-block.js',
  'docs/js/project-block.js',
  'docs/js/tapping-block.js',
  'docs/js/tapping-ui.js',
  'docs/js/calendar-block.js',
  'docs/js/calendar-ui.js',
  'docs/sw.js',
];
jsFiles.forEach((rel) => {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) fail(`필수 파일 누락: ${rel}`);
  execFileSync(process.execPath, ['--check', full], { stdio: 'inherit' });
});
ok(`JS 문법 검사 통과 (${jsFiles.length}개 파일)`);

// 2. index.html 인라인 스크립트 문법 & 핸들러 매핑 검사
const indexPath = path.join(DOCS, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');
if (!html.includes('<div id="appStage"') || !html.includes('</div><!-- /#appStage -->')) {
  fail('#appStage 방향 잠금 컨테이너가 올바르게 감싸지지 않았습니다.');
}

const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (!scriptMatches.length) fail('index.html에서 인라인 <script>를 찾을 수 없습니다.');
const inlineScript = scriptMatches[scriptMatches.length - 1][1];
const tmpScript = path.join(os.tmpdir(), `verify-inline-${Date.now()}.js`);
try {
  fs.writeFileSync(tmpScript, inlineScript, 'utf8');
  execFileSync(process.execPath, ['--check', tmpScript], { stdio: 'inherit' });
} finally {
  if (fs.existsSync(tmpScript)) fs.unlinkSync(tmpScript);
}
ok(`index.html 인라인 스크립트 문법 통과 (${inlineScript.length} chars)`);

const ignoredFns = new Set(['event', 'stopPropagation', 'preventDefault', 'confirm', 'alert', 'prompt', 'Number', 'String']);
const calledFns = new Set();
for (const m of html.matchAll(/on(?:click|change)="[^"]*?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
  if (!ignoredFns.has(m[1])) calledFns.add(m[1]);
}
for (const m of inlineScript.matchAll(/on(?:click|change)="[^"]*?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
  if (!ignoredFns.has(m[1])) calledFns.add(m[1]);
}
const missingHandlers = [...calledFns].filter((fn) => {
  const re = new RegExp(`(?:function\\s+${fn}\\b|const\\s+${fn}\\s*=|let\\s+${fn}\\s*=|window\\.${fn}\\s*=)`);
  return !re.test(inlineScript);
});
if (missingHandlers.length) fail(`정의되지 않은 핸들러 발견: ${missingHandlers.join(', ')}`);
ok(`인라인 이벤트 핸들러 매핑 통과 (${calledFns.size}개)`);

// 3. manifest.json & sw.js 에셋 확인
const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'manifest.json'), 'utf8'));
if (manifest.name !== '공사통합관리' || manifest.short_name !== '공사통합관리') {
  fail(`manifest 앱 이름 불일치: ${manifest.name}`);
}
['docs/icons/icon-192.png', 'docs/icons/icon-512.png', 'docs/icons/bg-glass.webp'].forEach((rel) => {
  if (!fs.existsSync(path.join(ROOT, rel))) fail(`아이콘/배경 에셋 누락: ${rel}`);
});
ok('manifest.json 및 다크 글래스 아이콘/배경 에셋 확인 통과');

// 4. 버전 일치 검사 (APP_VERSION === UI 배지 === CHANGELOG.md)
const verMatch = inlineScript.match(/const APP_VERSION\s*=\s*'([^']+)'/);
if (!verMatch) fail('index.html에서 APP_VERSION 상수를 찾을 수 없습니다.');
const appVer = verMatch[1];
if (!html.includes(`<span class="ver-pill">v${appVer}</span>`)) {
  fail(`상단 버전 배지와 APP_VERSION(v${appVer}) 불일치`);
}
const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
if (!changelog.includes(`## v${appVer}`)) {
  fail(`CHANGELOG.md에 ## v${appVer} 항목이 누락되었습니다.`);
}
ok(`버전 동기화 확인 통과 (v${appVer})`);

// 5. UI 컬러 이모티콘 금지 검사
const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
['docs/index.html', 'docs/js/calendar-ui.js', 'docs/js/auth-session.js', 'docs/js/gate-block.js', 'docs/js/change-tracker-block.js', 'docs/js/tapping-block.js', 'docs/js/tapping-ui.js'].forEach((rel) => {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  // 주석 제외 본문 검사
  const stripped = txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
  const m = stripped.match(emojiRe);
  if (m) fail(`UI 컬러 이모티콘 검출 (${rel}): "${m[0]}" — SF 단색 라인 SVG(.sf-ico)로 교체하세요.`);
});
ok('UI 컬러 이모티콘 0개 검사 통과 (Apple SF SVG 표준 준수)');

// 6. 공개 저장소 민감정보 검사
const forbiddenRe = /대륜|박인선|장남국|윤기용|김성종|윤주영|김상연|월계|신월곡|장위|미아|안민준|다울|녹양역|60대|친한 동기/;
const scanTargets = ['docs/index.html', 'docs/manifest.json', 'docs/sw.js', 'docs/js/glass-dock-kit.js', 'docs/js/auth-session.js', 'docs/js/gate-block.js', 'docs/js/change-tracker-block.js', 'docs/js/project-block.js', 'docs/js/tapping-block.js', 'docs/js/tapping-ui.js', 'docs/js/calendar-block.js', 'docs/js/calendar-ui.js', 'CHANGELOG.md', 'README.md'];
scanTargets.forEach((rel) => {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const m = txt.match(forbiddenRe);
  if (m) fail(`민감 키워드 검출 (${rel}): ${m[0]}`);
});
ok('공개 저장소 보안 감사 통과 (CLEAN)');

console.log('\n🎉 ALL VERIFICATION GATES PASSED!');
