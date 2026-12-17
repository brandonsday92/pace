import { useState, useEffect, useRef } from "react";
import { lookupBooks } from "./bookSearch.mjs";
import { useCloudLibrary } from "./useCloudLibrary.jsx";
import { DESIGN_LAB } from "./cloud.mjs";
import "./pace-v3.css";

// ─── BRAND TOKENS ─────────────────────────────────────────────────────────────
const C = {
  teal: "var(--pace-teal, #2C5F5D)",
  tealLight: "var(--pace-tealLight, #3A7A77)",
  gold: "var(--pace-gold, #C8A24D)",
  goldLight: "var(--pace-goldLight, #F0E6C8)",
  paper: "var(--pace-paper, #FAF8F2)",
  surface: "var(--pace-surface, #FFFFFF)",
  charcoal: "var(--pace-charcoal, #2B2B2B)",
  secondary: "var(--pace-secondary, #6B6B6B)",
  sage: "var(--pace-sage, #6F9D74)",
  sageBg: "var(--pace-sageBg, #EEF5EE)",
  terra: "var(--pace-terra, #C7774A)",
  terraBg: "var(--pace-terraBg, #FAF0EA)",
  border: "var(--pace-border, #E6E2D9)",
  shadow:     "0 2px 12px rgba(44,95,93,0.08)",
  shadowMd:   "0 4px 20px rgba(44,95,93,0.12)",
};

const T = {
  heading: "'Inter', -apple-system, sans-serif",
  body:    "'Inter', -apple-system, sans-serif",
};

// ─── CSS ANIMATIONS ──────────────────────────────────────────────────────────
const ANIM_CSS = `
html,body,#root {background:var(--pace-paper,#FAF8F2)!important;color:var(--pace-charcoal,#2B2B2B)!important;}
html[data-pace-dark="true"] button {color-scheme:dark;}
button:focus-visible,input:focus-visible {outline:2px solid var(--pace-gold,#C8A24D)!important;outline-offset:3px;}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;}}
@keyframes floatUp {
  0%   { opacity: 1; transform: translateY(0); }
  100% { opacity: 0; transform: translateY(-40px); }
}
@keyframes pulseBadge {
  0%   { transform: scale(1); }
  50%  { transform: scale(1.06); }
  100% { transform: scale(1); }
}
@keyframes fadeSlideUp {
  0%   { opacity: 0; transform: translateY(18px); }
  100% { opacity: 1; transform: translateY(0); }
}
@keyframes ripple {
  0%   { transform: scale(0); opacity: 0.5; }
  100% { transform: scale(4); opacity: 0; }
}
@keyframes countDown {
  0%   { transform: translateY(-8px); opacity: 0; }
  100% { transform: translateY(0);    opacity: 1; }
}
@keyframes pageFan {
  0%   { opacity: 0; transform: translateY(20px) scale(0.97); }
  60%  { opacity: 1; transform: translateY(-3px) scale(1.01); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
`;
if (typeof document !== "undefined") {
  const style = document.createElement("style");
  style.textContent = ANIM_CSS;
  document.head.appendChild(style);
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function getToday() {
  const today = new Date();
  today.setHours(0,0,0,0);
  return today;
}
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS   = ["Su","Mo","Tu","We","Th","Fr","Sa"];
const SPINE_COLORS = [C.teal, "#4A7C6F", C.gold, "#7A6B4A", "#6F9D74", "#8B6B5D"];

// Picks a spine color from a book's own id rather than its position in the
// shelf array, so deleting one book doesn't shift everyone else's color.
function spineColorFor(bookId) {
  let hash = 0;
  for (let i = 0; i < bookId.length; i++) hash = (hash * 31 + bookId.charCodeAt(i)) >>> 0;
  return SPINE_COLORS[hash % SPINE_COLORS.length];
}

// Zero-padded YYYY-MM-DD so log entries, dailyTotals, and readingDays always match
function dkey(d) {
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
}
function tkey() { return dkey(getToday()); }
function parseDate(s) {
  const [y,m,d] = s.split("-").map(Number);
  const dt = new Date(y, m-1, d); dt.setHours(0,0,0,0); return dt;
}
function toInput(d) { return dkey(d); }
function fmtShort(d) { return `${MONTHS[d.getMonth()].slice(0,3)} ${d.getDate()}`; }
function fmtFull(d)  { return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }

function buildReadingDays(preset, customSet, startDate, dueDate) {
  if(!Number.isFinite(+startDate)||!Number.isFinite(+dueDate)||dueDate<startDate||dueDate-startDate>3660*86400000)return [];
  const days = []; const cur = new Date(startDate);
  while (cur <= dueDate) {
    const dow = cur.getDay(); let add = false;
    if (preset === "daily")    add = true;
    else if (preset === "weekdays") add = dow >= 1 && dow <= 5;
    else if (preset === "weekends") add = dow === 0 || dow === 6;
    else if (preset === "custom")   add = customSet.has(cur.getTime());
    if (add) days.push(dkey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return days;
}

function getAdaptiveGoal(book) { return dailyGoal(book); }
function getScheduleStatus(book) {
  if(isFinished(book)) return {label:"Final page reached",icon:"ahead",color:C.sage};
  if(book.paused) return {label:"Paused",icon:"ontrack",color:C.secondary};
  if(book.dueDate<tkey()) return {label:"Past due",icon:"behind",color:C.terra};
  const ag=isClosed(book)||!book.readingDays.includes(tkey())?(forecast(book)[0]?.count||0):dailyGoal(book);
  if(!ag) return {label:"No reading days left",icon:"behind",color:C.terra};
  if(ag<book.basePPD) return {label:"Ahead of schedule",icon:"ahead",color:C.sage};
  if(ag===book.basePPD) return {label:"On schedule",icon:"ontrack",color:C.teal};
  return {label:"A little behind",icon:"behind",color:C.terra};
}
function calcStreak(book){return streaks(book).current;}

// ─── LOCAL STORAGE ────────────────────────────────────────────────────────────
const PREVIEW = DESIGN_LAB || globalThis.PACE_PREVIEW===true || new URLSearchParams(location.search).get('preview')==='1';
let loadFailed=false;
const STORE = PREVIEW ? 'pace_v3_demo_books_v1' : 'pace_books_v1';
// Keep the original books array readable by older versions of Pace.
const READER_STORE = PREVIEW ? 'pace_v3_demo_readers_v1' : 'pace_readers_v1';
const SELECTED_READER_STORE = PREVIEW ? 'pace_v3_demo_selected_reader' : 'pace_selected_reader';
const ME = 'me', EVERYONE = 'everyone';
const READER_COLORS = ['#2C5F5D','#9B7528','#527C58','#A14F2B','#715C88','#456F91'];
const primaryReader = () => ({id:ME,name:'Me',color:READER_COLORS[0],archived:false});
function validReaderId(id) { return typeof id==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id) && id!==EVERYONE; }
function readerId(b) { return validReaderId(b.readerId) ? b.readerId : ME; }
function normalizeReaders(raw,books,strict=false) {
  if(!Array.isArray(raw))throw Error('Invalid readers');
  const ids=new Set(), names=new Set();
  const result=raw.map(r=>{
    if(!r||!validReaderId(r.id)||ids.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.trim().length>40||names.has(r.name.trim().toLowerCase())||r.name.trim().toLowerCase()==='everyone'||!READER_COLORS.includes(r.color)||typeof r.archived!=='boolean')throw Error('Invalid reader');
    ids.add(r.id); names.add(r.name.trim().toLowerCase());
    return {id:r.id,name:r.name.trim(),color:r.color,archived:r.id===ME?false:r.archived};
  });
  if(!ids.has(ME)) {
    if(strict)throw Error('Missing primary reader');
    const primary=primaryReader();if(names.has('me'))primary.name='My reading';
    while(names.has(primary.name.toLowerCase()))primary.name=primary.name+' 1';
    result.unshift(primary); ids.add(ME); names.add(primary.name.toLowerCase());
  }
  for(const b of books){const id=readerId(b);if(ids.has(id))continue;if(strict)throw Error('Unknown book reader');let name='Recovered reader',i=1;while(names.has(name.toLowerCase()))name='Recovered reader '+(++i);result.push({id,name,color:READER_COLORS[result.length%READER_COLORS.length],archived:false});ids.add(id);names.add(name.toLowerCase());}
  return result;
}
function loadLibrary() {
  const books=loadBooks();
  try {
    const saved=localStorage.getItem(READER_STORE);
    return {books,readers:normalizeReaders(saved?JSON.parse(saved):PREVIEW?sampleReaders():[primaryReader()],books)};
  } catch {loadFailed=true;return {books,readers:normalizeReaders([primaryReader()],books)};}
}
function saveLibrary({books,readers}) {
  if(loadFailed)return false;
  try {localStorage.setItem(READER_STORE,JSON.stringify(readers));return saveBooks(books);}catch{return false;}
}
function selectedReader(readers) {
  try {const id=localStorage.getItem(SELECTED_READER_STORE);return id===EVERYONE||readers.some(r=>r.id===id&&!r.archived)?id:PREVIEW&&readers.some(r=>r.id==='demo-liam')?'demo-liam':ME;}catch{return ME;}
}
function findReader(readers,id) {return readers.find(r=>r.id===id)||primaryReader();}
function booksForReader(books,readers,selected,stats=false) {
  if(selected!==EVERYONE)return books.filter(b=>readerId(b)===selected);
  return stats?books:books.filter(b=>!findReader(readers,readerId(b)).archived);
}
function readerDay(books,date=tkey()) {
  const eligible=books.filter(b=>!b.archived&&!b.paused);
  const scheduled=eligible.filter(b=>b.readingDays.includes(date)&&(!isFinished(b)||b.completedDate===date));
  const target=scheduled.reduce((n,b)=>n+historicalGoal(b,date),0);
  const read=scheduled.reduce((n,b)=>n+(b.dailyTotals[date]||0),0);
  const extra=eligible.filter(b=>!scheduled.includes(b)).reduce((n,b)=>n+(b.dailyTotals[date]||0),0);
  const remaining=scheduled.reduce((n,b)=>n+(isClosed(b,date)||isFinished(b)?0:Math.max(0,Math.min(b.totalPages-b.pagesRead,dailyGoal(b,date)-(b.dailyTotals[date]||0)))),0);
  const goalMet=scheduled.length>0&&scheduled.every(b=>isFinished(b)||(b.dailyTotals[date]||0)>=historicalGoal(b,date));
  const overdue=eligible.filter(b=>!isFinished(b)&&b.dueDate<date).length;
  return {target,read,extra,remaining,goalMet,overdue,scheduled:scheduled.length,closed:scheduled.length>0&&remaining===0};
}
function sampleReaders(){return [{...primaryReader(),name:'Me'},{id:'demo-liam',name:'Liam',color:READER_COLORS[2],archived:false},{id:'demo-rachel',name:'Rachel',color:READER_COLORS[4],archived:false},{id:'demo-evelyn',name:'Evelyn',color:READER_COLORS[1],archived:false}]}
function sampleBooks(){
  const date=n=>{const d=getToday();d.setDate(d.getDate()+n);return dkey(d)};
  const sample=(id,readerId,title,author,total,start,due,preset,logs,isbn)=>{const readingDays=buildReadingDays(preset,new Set(),parseDate(date(-6)),parseDate(date(due)));return reconcile({id,readerId,title,author,totalPages:total,startingPage:start,dueDate:date(due),readingDays,preset,basePPD:Math.ceil((total-start)/readingDays.length),dailyTotals:{},log:[],coverUrl:isbn?'https://covers.openlibrary.org/b/isbn/'+isbn+'-M.jpg?default=false':null,closedDays:{},goalHistory:{}},logs.map(([n,pages],i)=>({id:id+'-session-'+i,date:date(n),pages,ts:'7:30 PM',mode:'pages',endPage:null})));};
  return [sample('demo1','demo-liam','The Hobbit','J. R. R. Tolkien',310,84,9,'daily',[[-3,14],[-2,18],[-1,20],[0,4]],'9780547928227'),sample('demo2','me','Atomic Habits','James Clear',320,62,12,'daily',[[-4,18],[-2,22],[-1,12]],'9780735211292'),sample('demo3','demo-evelyn','The Little Prince','Antoine de Saint-Exupéry',96,40,1,'daily',[[-2,26],[-1,30]],'9780156012195'),sample('demo4','demo-rachel','Pride and Prejudice','Jane Austen',279,40,12,'daily',[[-4,18],[-2,22],[-1,12],[0,6]],'9780141439518'),sample('demo5','demo-liam','The Lion, the Witch and the Wardrobe','C. S. Lewis',208,0,10,'daily',[[-2,12],[-1,14],[0,7]],'9780064471046')];
}

// Normalize any date string to zero-padded YYYY-MM-DD.
// Handles old format "2026-6-3" -> "2026-06-03" so books saved before the
// padding fix still work correctly.
function normDate(s) {
  if (!s) return s;
  const [y, m, d] = s.split("-").map(Number);
  return `${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
}

function migrateBook(b) {
  // The earlier edit panel could change startingPage without changing pagesRead.
  // Preserve visible progress and every history entry when repairing that mismatch.
  const logged=(b.log||[]).reduce((sum,e)=>sum+e.pages,0);
  const inferredStart=b.pagesRead-logged;
  const startingPage=Number.isInteger(inferredStart)&&inferredStart>=0&&inferredStart<b.totalPages?inferredStart:(b.startingPage||0);
  return {
    ...b,
    readerId: readerId(b),
    startingPage,
    dueDate:     normDate(b.dueDate),
    completedDate: normDate(b.completedDate),
    readingDays: (b.readingDays || []).map(normDate).sort(),
    // Also normalize keys in dailyTotals
    dailyTotals: Object.fromEntries(
      Object.entries(b.dailyTotals || {}).map(([k, v]) => [normDate(k), v])
    ),
    log: (b.log || []).map(e => ({ ...e, date: normDate(e.date) })),
    closedDays: Object.fromEntries(Object.entries(b.closedDays || {}).filter(([,v])=>v&&Number.isInteger(v.goal)&&v.goal>=0).map(([d,v])=>[normDate(d),v])),
    goalHistory: Object.fromEntries(Object.entries(b.goalHistory || {}).filter(([,v])=>Number.isInteger(v)&&v>=0).map(([d,v])=>[normDate(d),v])),
    catchUp: b.catchUp && typeof b.catchUp.date==='string' && typeof b.catchUp.sourceDate==='string' && Number.isInteger(b.catchUp.target) && b.catchUp.target>=0 ? {...b.catchUp,date:normDate(b.catchUp.date),sourceDate:normDate(b.catchUp.sourceDate)} : null,
  };
}

function loadBooks() {
  try {
    const saved=localStorage.getItem(STORE);
    const raw=saved?JSON.parse(saved):PREVIEW?sampleBooks():[];
    return raw.map(migrateBook);
  } catch { loadFailed=true; return []; }
}
function saveBooks(b) { if(loadFailed)return false;try { localStorage.setItem(STORE, JSON.stringify(b));return true; } catch { return false; } }

// Everything lives only in this browser's localStorage — no account, no cloud.
// These two give people a manual safety net: a JSON file they can keep, and
// carry to a new phone or browser if they ever need to.
function exportBooksToFile(books,readers) {
  const payload = { exportedAt: new Date().toISOString(), version: 2, books, readers };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url  = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pace-backup-${tkey()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function validateLibraryPayload(parsed) {
      const raw = Array.isArray(parsed?.books) ? parsed.books : (Array.isArray(parsed) ? parsed : null);
      if (!raw) throw new Error("bad format");
      const migrated=raw.map(migrateBook);
      const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&dkey(parseDate(d))===d;
      const ids=new Set();
      for(const b of migrated){
        if(typeof b.id!=='string'||!b.id||ids.has(b.id)||typeof b.title!=='string'||!b.title.trim()||!Number.isInteger(b.totalPages)||b.totalPages<1||!Number.isInteger(b.pagesRead)||b.pagesRead<0||b.pagesRead>b.totalPages||!Number.isInteger(b.startingPage||0)||(b.startingPage||0)<0||!validDate(b.dueDate)||!Array.isArray(b.readingDays)||!b.readingDays.every(validDate)||new Set(b.readingDays).size!==b.readingDays.length||!Number.isInteger(b.basePPD)||b.basePPD<0||!Array.isArray(b.log)||!b.log.every(e=>validDate(e.date)&&Number.isInteger(e.pages)&&e.pages>0)||!Object.entries(b.dailyTotals).every(([d,n])=>validDate(d)&&Number.isInteger(n)&&n>=0)||b.completedDate&&!validDate(b.completedDate))throw Error('bad book');
        ids.add(b.id);
        const normalized=reconcile(b);
        if(normalized.pagesRead!==b.pagesRead||Object.entries(normalized.dailyTotals).some(([d,n])=>b.dailyTotals[d]!==n)||Object.entries(b.dailyTotals).some(([d,n])=>n!==(normalized.dailyTotals[d]||0)))throw Error('inconsistent history');
      }
      if(parsed?.version===2&&!Array.isArray(parsed.readers))throw Error('Missing readers');
      const hasProfiles=Array.isArray(parsed?.readers);
      if(hasProfiles&&raw.some(b=>b.readerId!=null&&!validReaderId(b.readerId)))throw Error('Invalid book reader');
      const readers=normalizeReaders(hasProfiles?parsed.readers:[primaryReader()],migrated,hasProfiles);
      return {books:migrated,readers};
}
function importBooksFromFile(file, callback) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      callback(validateLibraryPayload(parsed));
    } catch {
      callback(null); // signals failure to the caller
    }
  };
  reader.onerror=()=>callback(null);
  reader.readAsText(file);
}

// ─── SHARED UI COMPONENTS ─────────────────────────────────────────────────────

// ─── SVG ICON COMPONENTS ─────────────────────────────────────────────────────

function IconLogo({ size = 32 }) {
  const s = size, h = Math.round(size * 1.2);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120" width={s} height={h}>
      <path d="M20 10 H80 V110 L50 90 L20 110 Z" fill="none" stroke="#2C5F5D" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round"/>
      <path d="M23 70 L50 60 L77 70 V106 L50 88 L23 106 Z" fill="#2C5F5D"/>
    </svg>
  );
}

// Unique ID counter so multiple BookmarkProgress instances never share a clipPath id
let _bpCounter = 0;

function BookmarkProgress({ pct, size = 32 }) {
  const [uid] = useState(() => `bp_${++_bpCounter}`);
  const fill  = Math.max(0, Math.min(1, pct / 100));
  const totalH = Math.round(size * 1.2);
  const clipY  = 120 * (1 - fill);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120" width={size} height={totalH} style={{ overflow:"visible" }}>
      <defs>
        <clipPath id={uid}>
          <rect x="0" y={clipY} width="100" height={120 - clipY} />
        </clipPath>
      </defs>
      {/* Unfilled outline */}
      <path d="M20 10 H80 V110 L50 90 L20 110 Z" fill="none" stroke={C.border} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round"/>
      {/* Filled teal layer clipped from bottom up */}
      {fill > 0 && (
        <>
          <path d="M20 10 H80 V110 L50 90 L20 110 Z" fill={C.teal} clipPath={`url(#${uid})`} opacity="0.15"/>
          <path d="M20 10 H80 V110 L50 90 L20 110 Z" fill="none" stroke={C.teal} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${uid})`}/>
        </>
      )}
    </svg>
  );
}

function IconHome({ size = 24, color = C.charcoal, active = false }) {
  const c = active ? C.teal : color;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>
      <path d="M9 21v-6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6"/>
      <path d="M12 1v1M18 2.5l-.7.7M6 2.5l.7.7" stroke={C.gold} strokeWidth="1.5"/>
    </svg>
  );
}

function IconShelf({ size = 24, color = C.charcoal, active = false }) {
  const c = active ? C.teal : color;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h4v16H4zM9 4h4v16H9z"/>
      <path d="M14 4.5l3.5 15.5M17.5 4l1.5 6" opacity="0.4"/>
    </svg>
  );
}

function IconHistory({ size = 24, color = C.charcoal, active = false }) {
  const c = active ? C.teal : color;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 8v4l3 3"/>
      <path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5"/>
    </svg>
  );
}

function IconLogReading({ size = 24, color = C.teal }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 6s3-1 10-1 10 1 10 1v11s-3-1-10-1-10 1-10 1z"/>
      <path d="M12 5v11"/>
      <path d="M3 19c2 2 5 2 7 0l8-4a1.5 1.5 0 0 0-1-3h-4"/>
    </svg>
  );
}

function IconAdd({ size = 24, color = C.charcoal }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19"/>
      <line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
  );
}

function IconStatusAhead({ size = 20 }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={C.sage} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3h14v18l-7-4-7 4V3z"/>
      <path d="M12 14V8M9 11l3-3 3 3"/>
    </svg>
  );
}

function IconStatusOnTrack({ size = 20 }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={C.teal} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3h14v18l-7-4-7 4V3z"/>
      <path d="M9 10l2 2 4-4"/>
    </svg>
  );
}

function IconStatusBehind({ size = 20 }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={C.terra} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3h14v18l-7-4-7 4V3z"/>
      <path d="M9 11h6"/>
    </svg>
  );
}

function TopBar({ title, onBack, rightAction }) {
  return (
    <div style={{ display:"flex", alignItems:"center", padding:"10px 18px 0", gap:12 }}>
      {onBack && (
        <button onClick={onBack} aria-label="Go back" style={{ background:"none", border:"none", cursor:"pointer", padding:"10px 12px 10px 0", color:C.secondary, lineHeight:1, display:"flex", alignItems:"center" }}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke={C.secondary} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6"/>
          </svg>
        </button>
      )}
      <span style={{ flex:1, minWidth:0, overflowWrap:"anywhere", fontFamily:T.heading, fontSize:19, fontWeight:600, color:C.charcoal }}>{title}</span>
      {rightAction}
    </div>
  );
}

function Label({ children }) {
  return <div style={{ fontFamily:T.body, fontSize:11, color:C.secondary, textTransform:"uppercase", letterSpacing:".07em", marginBottom:6 }}>{children}</div>;
}

function PaceInput({ style={}, ...props }) {
  return (
    <input {...props} style={{
      width:"100%", minWidth:0, maxWidth:"100%", padding:"10px 12px", fontSize:16, fontFamily:T.body,
      border:`1px solid ${C.border}`, borderRadius:10, background:C.surface,
      color:C.charcoal, marginBottom:10, outline:"none",
      boxShadow:"none", WebkitAppearance:"none", ...style
    }} />
  );
}

function BtnPrimary({ onClick, children, style={} }) {
  return (
    <button onClick={onClick} style={{
      minHeight:44, padding:"9px 14px", fontSize:13, fontWeight:600, fontFamily:T.body,
      background:"#2C5F5D", color:"#fff", border:"none", borderRadius:10, cursor:"pointer",
      boxShadow:"none", marginTop:6, letterSpacing:".01em", ...style
    }}>{children}</button>
  );
}

function BtnSecondary({ onClick, children, style={} }) {
  return (
    <button onClick={onClick} style={{
      minHeight:44, padding:"9px 12px", fontSize:13, fontWeight:500, fontFamily:T.body,
      background:"transparent", color:C.teal, border:`1px solid ${C.border}`,
      borderRadius:10, cursor:"pointer", marginTop:6, ...style
    }}>{children}</button>
  );
}

function Card({ children, style={}, onClick }) {
  return (
    <div onClick={onClick} style={{
      background:C.surface, border:`1px solid ${C.border}`, borderRadius:15,
      padding:"13px 14px", marginBottom:9, boxShadow:"none",
      cursor: onClick ? "pointer" : "default", ...style
    }}>{children}</div>
  );
}

function Divider() {
  return <div style={{ height:1, background:C.border, margin:"16px 0" }} />;
}

// Branded replacement for window.alert()/confirm() — a plain browser dialog
// looks completely out of place in an app this considered.
function AppModal({ message, confirmLabel="OK", cancelLabel=null, onConfirm, onCancel }) {
  if (!message) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Pace message" style={{
      position:"fixed", top:0, bottom:0, left:"50%", transform:"translateX(-50%)",
      width:"100%", maxWidth:480,
      background:"rgba(43,43,43,0.45)",
      display:"flex", alignItems:"center", justifyContent:"center",
      zIndex:300, padding:"calc(24px + var(--pace-safe-top, 0px)) calc(24px + var(--pace-safe-right, 0px)) calc(24px + var(--pace-safe-bottom, 0px)) calc(24px + var(--pace-safe-left, 0px))", overflowY:"auto",
    }}>
      <div style={{
        background:C.surface, borderRadius:20, padding:"26px 22px", width:"100%", maxWidth:320,
        boxShadow:C.shadowMd, textAlign:"center", animation:"fadeSlideUp 250ms ease-out", maxHeight:"100%", overflowY:"auto",
      }}>
        <div style={{ fontFamily:T.heading, fontSize:17, color:C.charcoal, lineHeight:1.5, marginBottom:22 }}>{message}</div>
        <div style={{ display:"flex", gap:10 }}>
          {cancelLabel && (
            <button onClick={onCancel} style={{
              flex:1, padding:"12px", fontSize:14, fontWeight:500, fontFamily:T.body,
              background:C.surface, color:C.secondary, border:`1.5px solid ${C.border}`,
              borderRadius:14, cursor:"pointer",
            }}>{cancelLabel}</button>
          )}
          <button onClick={onConfirm} style={{
            flex:1, padding:"12px", fontSize:14, fontWeight:600, fontFamily:T.body,
            background:"#2C5F5D", color:"#fff", border:"none", borderRadius:14, cursor:"pointer",
          }}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ─── MINI CALENDAR ────────────────────────────────────────────────────────────
function MiniCalendar({ calState, onShift, selectedTime, onSelect, readingSet, dueTime, mode }) {
  const { y, m } = calState;
  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m+1, 0).getDate();
  const todayTime = getToday().getTime();

  return (
    <div style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:16, padding:16, marginBottom:16 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:14 }}>
        <button onClick={() => onShift(-1)} style={{ background:"none", border:`1px solid ${C.border}`, borderRadius:10, padding:"5px 11px", color:C.secondary, cursor:"pointer", fontSize:15 }}>‹</button>
        <span style={{ fontFamily:T.heading, fontSize:17, color:C.charcoal, fontWeight:500 }}>{MONTHS[m]} {y}</span>
        <button onClick={() => onShift(1)} style={{ background:"none", border:`1px solid ${C.border}`, borderRadius:10, padding:"5px 11px", color:C.secondary, cursor:"pointer", fontSize:15 }}>›</button>
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:3 }}>
        {DAYS.map(l => <div key={l} style={{ fontSize:10, color:C.secondary, textAlign:"center", paddingBottom:6, fontWeight:600, letterSpacing:".04em" }}>{l}</div>)}
        {Array(firstDay).fill(null).map((_,i) => <div key={`e${i}`} />)}
        {Array(daysInMonth).fill(null).map((_,i) => {
          const d = i+1, dt = new Date(y,m,d), t = dt.getTime();
          const isPast      = dt < getToday();
          const beyondDue   = dueTime && t > dueTime;
          const isSel       = mode === "due" ? selectedTime && t === selectedTime : readingSet && readingSet.has(t);
          const isToday     = t === todayTime;
          const disabled    = isPast || beyondDue;
          return (
            <button key={d} disabled={!!disabled} aria-pressed={!!isSel} aria-label={fmtFull(dt)} onClick={() => onSelect(t, dt)} style={{
              aspectRatio:"1", minHeight:36, display:"flex", alignItems:"center", justifyContent:"center",
              fontSize:13, borderRadius: isSel && mode==="due" ? "50%" : 8,
              background: isSel ? "#2C5F5D" : "transparent",
              border: isToday && !isSel ? `1.5px solid ${C.teal}` : "1.5px solid transparent",
              color: disabled ? C.border : isSel ? "#fff" : C.charcoal,
              cursor: disabled ? "default" : "pointer",
              fontWeight: isToday ? 600 : 400,
            }}>{d}</button>
          );
        })}
      </div>
    </div>
  );
}

// ─── SHELF SCREEN ─────────────────────────────────────────────────────────────
function isClosed(b,date=tkey()) {return Boolean(b.closedDays?.[date]);}
function dailyGoal(book, date=tkey()) {
  const days = book.readingDays.filter(d=>d>=date);
  if (!days.length) return 0;
  const before = book.pagesRead-Object.entries(book.dailyTotals||{}).reduce((s,[d,n])=>s+(d>=date?n:0),0);
  const left=Math.max(0,book.totalPages-before);
  if(book.goalHistory?.[date]!=null) return Math.min(left,book.goalHistory[date]);
  if(book.catchUp?.date===date && Number.isInteger(book.catchUp.target)) return Math.min(left,Math.max(0,book.catchUp.target));
  return Math.ceil(left/days.length);
}
function isFinished(b) { return b.pagesRead>=b.totalPages; }
function todayRemaining(b) { return isFinished(b)||b.paused||isClosed(b)||!b.readingDays.includes(tkey())?0:Math.max(0,Math.min(b.totalPages-b.pagesRead,dailyGoal(b)-(b.dailyTotals[tkey()]||0))); }
function historicalGoal(b,d) { return b.goalHistory?.[d] ?? dailyGoal(b,d); }
function nextReadingDate(b) {
  const d=parseDate(b.dueDate); if(d<getToday())d.setTime(+getToday());
  do {d.setDate(d.getDate()+1);} while(b.preset==='weekdays'&&(d.getDay()===0||d.getDay()===6)||b.preset==='weekends'&&d.getDay()!==0&&d.getDay()!==6);
  return dkey(d);
}
// Forecast exact integer page allocations. A catch-up boost applies on one
// scheduled day; the remaining dates adapt from the resulting page count.
function forecast(b, from=tkey(), includeToday=false) {
  let left=Math.max(0,b.totalPages-b.pagesRead);
  const dates=b.readingDays.filter(d=>d>from||(includeToday&&d===from&&!isClosed(b,from)));
  return dates.map((d,i)=>{
    const n=d===from?todayRemaining(b):b.catchUp?.date===d?Math.min(left,b.catchUp.target):Math.ceil(left/(dates.length-i));
    const count=Math.max(0,Math.min(left,n)); left-=count;return {d,count};
  });
}
function readingCloseOutcome(goal,read,left,futureCount,basePPD) {
  const short=Math.max(0,Math.min(left,goal-read));
  const nextPace=futureCount>0?Math.ceil(left/futureCount):null;
  const met=read>=goal;
  const onPace=nextPace!==null&&nextPace<=basePPD;
  return {short,met,onPace,nextPace,celebrate:futureCount>0&&(met||onPace)};
}
function closeReading(b,date,strategy) {
  if(isFinished(b)||b.paused||isClosed(b,date)||!b.readingDays.includes(date)||date!==tkey())return b;
  const goal=dailyGoal(b,date),read=b.dailyTotals[date]||0,left=b.totalPages-b.pagesRead;
  const short=Math.max(0,Math.min(left,goal-read));
  let readingDays=[...b.readingDays],dueDate=b.dueDate,catchUp=null,addedDate=null;
  const future=readingDays.filter(d=>d>date);
  if(readingCloseOutcome(goal,read,left,future.length,b.basePPD).celebrate)strategy='spread';
  if(strategy==='extend') {addedDate=nextReadingDate(b);readingDays.push(addedDate);dueDate=addedDate;}
  if(strategy==='catch'&&future.length)catchUp={date:future[0],target:Math.min(left,Math.ceil((left-short)/future.length)+short),sourceDate:date};
  const goalHistory={...b.goalHistory};
  b.readingDays.filter(d=>d<date).forEach(d=>{if(goalHistory[d]==null)goalHistory[d]=dailyGoal(b,d)});
  goalHistory[date]=goal;
  return {...b,readingDays,dueDate,catchUp,goalHistory,closedDays:{...b.closedDays,[date]:{goal,strategy,addedDate,previousDue:b.dueDate}}};
}
function reopenReading(b,date=tkey()) {
  const entry=b.closedDays?.[date];if(!entry)return b;
  const closedDays={...b.closedDays};delete closedDays[date];
  const canRestore=entry.addedDate&&b.dueDate===entry.addedDate;
  return {...b,closedDays,catchUp:b.catchUp?.sourceDate===date?null:b.catchUp,readingDays:canRestore?b.readingDays.filter(d=>d!==entry.addedDate):b.readingDays,dueDate:canRestore?entry.previousDue:b.dueDate};
}
function streaks(b,goalOnly=false) {
  let current=0,best=0;
  const end=isFinished(b)&&b.completedDate?b.completedDate:tkey();
  for(const d of b.readingDays.filter(x=>x<=end)) {
    const target=historicalGoal(b,d), got=b.dailyTotals[d]||0;
    if(got>0&&(!goalOnly||(target>0&&got>=target))) {current++;best=Math.max(best,current);}
    else if(d!==tkey()||isClosed(b,d)) current=0;
  }
  return {current,best};
}
function reconcile(b, log=b.log, startingPage=b.startingPage||0, totalPages=b.totalPages) {
  const dailyTotals={}; let pagesRead=startingPage, completedDate;
  for(const e of [...log].sort((a,b)=>a.date.localeCompare(b.date))) {
    dailyTotals[e.date]=(dailyTotals[e.date]||0)+e.pages;
    pagesRead+=e.pages;
    if(pagesRead>=totalPages&&!completedDate) completedDate=e.date;
  }
  return {...b,log,startingPage,totalPages,pagesRead,dailyTotals,completedDate};
}
function makePlan(b, due, preset, selected) {
  const today=tkey();
  const closedDays={...b.closedDays}; delete closedDays[today];
  const past=b.readingDays.filter(d=>d<today);
  const goalHistory={...b.goalHistory};
  past.forEach(d=>{if(goalHistory[d]==null) goalHistory[d]=dailyGoal(b,d)});
  const future=buildReadingDays(preset,new Set(selected.map(d=>parseDate(d).getTime())),getToday(),parseDate(due));
  if(!future.length) return null;
  return {...b,dueDate:due,preset,readingDays:[...past,...future],goalHistory,closedDays,catchUp:null,paused:false,basePPD:Math.ceil((b.totalPages-b.pagesRead+(b.dailyTotals[today]||0))/future.length)};
}
const small={fontFamily:T.body,fontSize:12,color:C.secondary,lineHeight:1.5};
const heading={fontFamily:T.heading,fontWeight:600,fontSize:20,color:C.charcoal};
const section={fontFamily:T.body,fontSize:11,letterSpacing:'.07em',textTransform:'uppercase',color:C.secondary,margin:'22px 0 10px'};
const shell={minHeight:'var(--pace-screen-height, 100vh)',background:C.paper,paddingBottom:32,minWidth:0};
const body={padding:'14px 18px 0'};
const linkStyle={background:'transparent',border:0,color:C.teal,fontFamily:T.body,fontSize:13,padding:'10px 0',cursor:'pointer'};
function Field({label,children}) {return <label style={{display:'block',...small,marginBottom:10}}><span style={{display:'block',...section,margin:'0 0 6px'}}>{label}</span>{children}</label>}
function Chips({options,value,onChange}) {return <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:16}}>{options.map(([k,l])=><button key={k} aria-pressed={k===value} onClick={()=>onChange(k)} style={{border:`1px solid ${k===value?C.teal:C.border}`,background:k===value?"#2C5F5D":C.surface,color:k===value?'white':C.charcoal,borderRadius:9,minHeight:44,padding:'8px 12px',cursor:'pointer',fontFamily:T.body,fontSize:13}}>{l}</button>)}</div>}
const PRESETS=[['daily','Every day'],['weekdays','Weekdays'],['weekends','Weekends'],['custom','Custom days']];
function ScheduleFields({due,setDue,preset,setPreset,selected,setSelected}) {
  const [cal,setCal]=useState(()=>({y:getToday().getFullYear(),m:getToday().getMonth()}));
  return <><Field label="Finish by"><PaceInput type="date" min={tkey()} value={due} onChange={e=>{setDue(e.target.value);setSelected(s=>s.filter(d=>d<=e.target.value))}}/></Field><div style={section}>Which days will you read?</div><Chips options={PRESETS} value={preset} onChange={setPreset}/>{preset==='custom'&&<><MiniCalendar calState={cal} onShift={n=>setCal(c=>{const d=new Date(c.y,c.m+n,1);return {y:d.getFullYear(),m:d.getMonth()}})} readingSet={new Set(selected.map(d=>parseDate(d).getTime()))} dueTime={due?parseDate(due).getTime():null} mode="custom" onSelect={(_,dt)=>setSelected(s=>s.includes(dkey(dt))?s.filter(x=>x!==dkey(dt)):[...s,dkey(dt)].sort())}/><p style={small}>{selected.length} days selected</p></>}</>;
}
function Status({book}) {const s=getScheduleStatus(book);return <span style={{fontSize:12,color:s.color,display:'inline-flex',alignItems:'center',gap:5}}>{s.icon==='behind'?<IconStatusBehind size={16}/>:s.icon==='ahead'?<IconStatusAhead size={16}/>:<IconStatusOnTrack size={16}/>} {s.label}</span>}
function ReaderAvatar({reader,size=24}) {
  const initials=reader.name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
  return <span aria-hidden="true" style={{display:'inline-grid',placeItems:'center',width:size,height:size,flexShrink:0,borderRadius:'50%',background:reader.color,color:'white',fontSize:size<=24?11:15,fontWeight:600}}>{initials}</span>;
}
function ReaderTag({reader}) {
  return <span style={{display:'inline-flex',alignItems:'center',gap:6,...small,marginBottom:6,overflowWrap:'anywhere'}}><ReaderAvatar reader={reader} size={20}/>{reader.name}{reader.archived?' (archived)':''}</span>;
}
function ReaderPicker({readers,selected,onSelect,onManage,stats=false}) {
  const available=readers.filter(r=>stats||!r.archived);
  const chip=(id,name,r)=><button key={id} onClick={()=>onSelect(id)} aria-pressed={selected===id} style={{display:'inline-flex',alignItems:'center',gap:6,minHeight:42,padding:'7px 12px',maxWidth:'100%',borderRadius:22,border:`1px solid ${selected===id?C.teal:C.border}`,background:selected===id?'#2C5F5D':C.surface,color:selected===id?'white':C.charcoal,fontFamily:T.body,fontSize:13,cursor:'pointer',overflowWrap:'anywhere'}}>{r&&<ReaderAvatar reader={r} size={22}/>}<span style={{minWidth:0}}>{name}</span></button>;
  return <div style={{marginBottom:18}}><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,marginBottom:7}}><span style={{...section,margin:0}}>Readers</span><button style={linkStyle} onClick={onManage}>Manage readers</button></div><div style={{display:'flex',flexWrap:'wrap',gap:7}}>{available.length>1||selected===EVERYONE?chip(EVERYONE,'Everyone'):null}{available.map(r=>chip(r.id,r.name+(r.archived?' (archived)':''),r))}</div></div>;
}
function ReaderSelect({readers,value,onChange,includeArchived=false,label="Who's reading?"}) {
  return <Field label={label}><select value={value} onChange={e=>onChange(e.target.value)} style={{width:'100%',minWidth:0,padding:'12px 14px',fontSize:16,fontFamily:T.body,color:C.charcoal,background:C.surface,border:`1px solid ${C.border}`,borderRadius:14,marginBottom:12}}>{!value&&<option value="">Choose a reader…</option>}{readers.filter(r=>!r.archived||(includeArchived&&r.id===value)).map(r=><option key={r.id} value={r.id}>{r.name}{r.archived?' (archived)':''}</option>)}</select></Field>;
}
function ReadersScreen({readers,books,onSave,onArchive,onBack}) {
  const [edit,setEdit]=useState(null),[name,setName]=useState(''),[color,setColor]=useState(READER_COLORS[1]),[msg,setMsg]=useState(null),[confirm,setConfirm]=useState(null);
  const begin=r=>{setEdit(r?.id||'new');setName(r?.name||'');setColor(r?.color||READER_COLORS[readers.length%READER_COLORS.length]);};
  const save=()=>{const clean=name.trim();if(!clean||clean.length>40||clean.toLowerCase()==='everyone'||readers.some(r=>r.id!==edit&&r.name.toLowerCase()===clean.toLowerCase())){setMsg('Choose a unique reader name of 1–40 characters. Everyone is reserved for the combined view.');return;}onSave(edit==='new'?null:edit,clean,color);setEdit(null);};
  const entry=r=><Card key={r.id} style={{padding:14}}><div style={{display:'flex',gap:10,alignItems:'center'}}><ReaderAvatar reader={r} size={40}/><div style={{flex:1,minWidth:0}}><div style={{...heading,fontSize:22,overflowWrap:'anywhere'}}>{r.name}</div><div style={small}>{r.id===ME?'Primary reader':'Managed reader'} · {books.filter(b=>readerId(b)===r.id).length} books</div></div><button style={linkStyle} onClick={()=>begin(r)}>Edit</button></div>{r.id!==ME&&<button style={{...linkStyle,display:'block',marginTop:8,color:r.archived?C.teal:C.secondary}} onClick={()=>r.archived?onArchive(r.id,false):setConfirm(r)}>{r.archived?'Restore reader':'Archive reader'}</button>}</Card>;
  return <div style={shell}><TopBar title="Your readers" onBack={onBack}/><div style={body}><p style={small}>Keep separate reading journeys for each reader. Parent accounts can link to a profile in Cloud & storage.</p>{edit!==null?<Card style={{marginTop:18}}><div style={heading}>{edit==='new'?'Add a reader':'Edit reader'}</div><Field label="Reader name"><PaceInput value={name} maxLength={40} onChange={e=>setName(e.target.value)} placeholder="e.g. Sam"/></Field><Label>Profile color</Label><div style={{display:'flex',flexWrap:'wrap',gap:12,margin:'10px 0 18px'}}>{READER_COLORS.map((c,i)=><button key={c} aria-label={['Teal','Gold','Sage','Terracotta','Lavender','Blue'][i]} aria-pressed={c===color} onClick={()=>setColor(c)} style={{width:42,height:42,borderRadius:'50%',background:c,color:'white',border:c===color?`3px solid ${C.charcoal}`:'3px solid transparent',fontSize:18,cursor:'pointer'}}>{c===color?'✓':''}</button>)}</div><BtnPrimary onClick={save}>Save reader</BtnPrimary><BtnSecondary onClick={()=>setEdit(null)}>Cancel</BtnSecondary></Card>:<BtnSecondary style={{margin:'16px 0'}} onClick={()=>begin(null)}>+ Add a reader</BtnSecondary>}<div style={section}>Active readers</div>{readers.filter(r=>!r.archived).map(entry)}{readers.some(r=>r.archived)&&<><div style={section}>Archived readers</div><p style={small}>Their books and stats are preserved. Restore a reader to resume their shelf.</p>{readers.filter(r=>r.archived).map(entry)}</>}</div><AppModal message={msg||(confirm?`Archive ${confirm.name}? Their books and history will stay in Pace, but their shelf and daily targets will be hidden until restored.`:null)} confirmLabel={confirm?'Archive reader':'OK'} cancelLabel={confirm?'Cancel':null} onCancel={()=>setConfirm(null)} onConfirm={()=>{if(confirm){onArchive(confirm.id,true);if(edit===confirm.id)setEdit(null);setConfirm(null)}else setMsg(null)}}/></div>;
}
function FamilyReading({readers,books,onSelect}) {
  const active=readers.filter(r=>!r.archived);
  return <Card><div style={heading}>Today's reading by reader</div><p style={{...small,margin:'4px 0 12px'}}>Select a reader to see their shelf.</p>{active.map(r=>{const d=readerDay(books.filter(b=>readerId(b)===r.id));const status=d.goalMet?'Goal met':d.closed?'Done for today':d.remaining?`${d.remaining} pages to go`:d.extra?'Reading logged':'No reading planned';return <button key={r.id} onClick={()=>onSelect(r.id)} style={{width:'100%',textAlign:'left',background:'none',border:0,borderTop:`1px solid ${C.border}`,color:C.charcoal,padding:'13px 0',cursor:'pointer',fontFamily:T.body}}><div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><ReaderAvatar reader={r}/><strong style={{flex:1,minWidth:0,overflowWrap:'anywhere'}}>{r.name}</strong><span style={{fontSize:12,color:d.goalMet?C.sage:d.closed?C.teal:d.remaining?C.terra:C.secondary}}>{status}</span></div>{d.scheduled>0&&<><div style={{height:5,background:C.border,borderRadius:6,overflow:'hidden',marginTop:10}}><div style={{height:'100%',width:`${d.target?Math.min(100,100*d.read/d.target):100}%`,background:d.goalMet?C.sage:C.gold,borderRadius:6}}/></div><div style={{...small,marginTop:5}}>{d.read} of {d.target} planned pages{d.extra?` · ${d.extra} additional pages`:''}</div></>}{!d.scheduled&&d.extra>0&&<div style={small}>{d.extra} pages logged</div>}{d.overdue>0&&<div style={{...small,color:C.terra,marginTop:4}}>{d.overdue} past-due {d.overdue===1?'book':'books'}</div>}</button>})}</Card>;
}
function BookCard({book,onClick,reader}) {
  const pct=Math.round(100*book.pagesRead/book.totalPages), done=isFinished(book), remaining=todayRemaining(book);
  const next=book.readingDays.find(d=>d>tkey());
  const caption=done?'Final page reached':book.paused?'Paused':isClosed(book)?`${book.dailyTotals[tkey()]||0} pages read · day closed`:book.dueDate<tkey()?'Past due':book.readingDays.includes(tkey())?(remaining?`${remaining} pages to go`:'Today’s reading done'):next?`Next reading ${fmtShort(parseDate(next))}`:'No upcoming reading days';
  return <button onClick={onClick} style={{width:'100%',display:'flex',textAlign:'left',background:C.surface,border:`1px solid ${C.border}`,borderRadius:20,overflow:'hidden',boxShadow:C.shadow,marginBottom:12,cursor:'pointer',fontFamily:T.body,color:C.charcoal}}><div style={{width:5,background:spineColorFor(book.id),flexShrink:0}}/><div style={{flex:1,padding:16,minWidth:0}}><div style={{display:'flex',gap:12,alignItems:'center'}}>{book.coverUrl&&<img src={book.coverUrl} alt="" style={{width:44,height:64,objectFit:'cover',borderRadius:5}} onError={e=>e.currentTarget.style.display='none'}/>}<div style={{flex:1,minWidth:0}}>{reader&&<ReaderTag reader={reader}/>}<div style={{...heading,fontSize:22,overflowWrap:'anywhere'}}>{book.title}</div>{book.author&&<div style={small}>{book.author}</div>}<div style={{color:C.teal,fontSize:15,fontWeight:600,marginTop:6}}>{caption}</div></div><BookmarkProgress pct={pct} size={24}/></div><div style={{display:'flex',justifyContent:'space-between',gap:8,marginTop:12,flexWrap:'wrap'}}><Status book={book}/><span style={small}>Due {fmtShort(parseDate(book.dueDate))}</span></div>{isClosed(book)&&!done&&!book.paused&&<div style={{...small,marginTop:8}}>{forecast(book)[0]?`${fmtShort(parseDate(forecast(book)[0].d))}: ${forecast(book)[0].count} pages planned`:"Choose a new finish date"}</div>}<div style={{height:4,background:C.border,borderRadius:8,marginTop:10,overflow:'hidden'}}><div style={{width:`${pct}%`,height:'100%',background:spineColorFor(book.id),transition:'width .5s'}}/></div><div style={{...small,textAlign:'right',marginTop:4}}>{pct}% complete</div></div></button>
}
function Shelf({books,onOpen,onAdd,readers,selectedReaderId,onSelectReader,onManageReaders}) {
  const [finishedOpen,setFinishedOpen]=useState(false),[archivedOpen,setArchivedOpen]=useState(false);
  const active=books.filter(b=>!b.archived&&!isFinished(b)&&!b.paused);
  const scheduled=active.filter(b=>b.dueDate>=tkey()&&b.readingDays.includes(tkey()));
  const closed=scheduled.filter(b=>isClosed(b));
  const today=scheduled.filter(b=>!isClosed(b)&&todayRemaining(b)>0), met=scheduled.filter(b=>!isClosed(b)&&todayRemaining(b)===0);
  const overdue=active.filter(b=>b.dueDate<tkey());
  const upcoming=active.filter(b=>!scheduled.includes(b)&&!overdue.includes(b));
  const total=today.reduce((s,b)=>s+todayRemaining(b),0);
  const group=(name,arr)=>arr.length>0&&<><div style={section}>{name}</div>{arr.map(b=><BookCard key={b.id} book={b} reader={selectedReaderId===EVERYONE?findReader(readers,readerId(b)):null} onClick={()=>onOpen(b.id)}/>)}</>;
  const collapsed=(name,arr,open,set)=>arr.length>0&&<><button onClick={()=>set(!open)} aria-expanded={open} style={{...linkStyle,width:'100%',textAlign:'left',borderTop:`1px solid ${C.border}`,marginTop:10}}>{name} ({arr.length}) <span style={{float:'right'}}>{open?'−':'+'}</span></button>{open&&arr.map(b=><BookCard key={b.id} book={b} reader={selectedReaderId===EVERYONE?findReader(readers,readerId(b)):null} onClick={()=>onOpen(b.id)}/>)}</>;
  return <div style={shell}><div style={{padding:'24px 20px 0',display:'flex',justifyContent:'space-between',alignItems:'center'}}><div style={{display:'flex',alignItems:'center',gap:9}}><IconLogo size={28}/><span style={{...heading,fontSize:30}}>Pace</span></div><button onClick={onAdd} style={{background:"#2C5F5D",color:'white',border:0,borderRadius:22,padding:'11px 16px',fontWeight:600,cursor:'pointer'}}>+ Add book</button></div><div style={body}><div style={{...small,marginBottom:12}}>{getToday().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</div><ReaderPicker readers={readers} selected={selectedReaderId} onSelect={onSelectReader} onManage={onManageReaders}/>{selectedReaderId===EVERYONE&&readers.filter(r=>!r.archived).length>1&&<FamilyReading readers={readers} books={books} onSelect={onSelectReader}/>}{books.length===0?<Card style={{textAlign:'center',padding:'36px 20px'}}><IconLogo size={44}/><div style={{...heading,margin:'16px 0 8px'}}>Your next story is waiting.</div><p style={small}>Add a book and Pace will figure out how many pages to read each day.</p><BtnPrimary onClick={onAdd} style={{marginTop:20}}>Start your first book</BtnPrimary></Card>:<><Card style={{background:"#2C5F5D",color:'white',border:0,padding:'24px 22px'}}><div style={{fontSize:11,textTransform:'uppercase',letterSpacing:'.08em',opacity:.8}}>{selectedReaderId===EVERYONE?"Everyone’s reading":selectedReaderId===ME?"Today's reading":`${findReader(readers,selectedReaderId).name}’s reading`}</div><div style={{fontSize:56,fontWeight:600,lineHeight:1.1,marginTop:8}}>{total}</div><div style={{fontFamily:T.heading,fontSize:21,fontStyle:'italic'}}>pages {total?'to go':'left today'}</div><div style={{fontSize:13,marginTop:12,opacity:.9}}>{total?`Across ${today.length} book${today.length===1?'':'s'}`:closed.length?'Reading wrapped up.':scheduled.length?'Today’s reading done.':'A little room to breathe.'}</div></Card>{group('Today’s reading',today)}{group('Today’s reading done',met)}{group('Today’s reading — closed',closed)}{group('Past due',overdue)}{group('Upcoming reading',upcoming)}{group('Paused',books.filter(b=>b.paused&&!b.archived&&!isFinished(b)))}{collapsed('Finished books',books.filter(b=>isFinished(b)&&!b.archived),finishedOpen,setFinishedOpen)}{collapsed('Archived books',books.filter(b=>b.archived),archivedOpen,setArchivedOpen)}</>}</div></div>
}
function AddBook({onSave,onBack,draft,readers,defaultReaderId}) {
  const [assigned,setAssigned]=useState(draft?.readerId??defaultReaderId??ME);
  const [title,setTitle]=useState(draft?.title||''),[author,setAuthor]=useState(draft?.author||''),[coverUrl,setCover]=useState(draft?.coverUrl||null),[pages,setPages]=useState(String(draft?.totalPages||'')),[start,setStart]=useState(String(draft?.startingPage||''));
  const [due,setDue]=useState(draft?.dueDate||''),[preset,setPreset]=useState(draft?.preset||'daily'),[selected,setSelected]=useState(draft?.readingDays||[]);
  const [query,setQuery]=useState(''),[results,setResults]=useState([]),[searchState,setSearchState]=useState('idle'),[manual,setManual]=useState(!!draft),[msg,setMsg]=useState(null),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(manual||query.trim().length<2){setResults([]);setSearchState('idle');return;}
    const controller=new AbortController();
    setResults([]);setSearchState('loading');
    const timer=setTimeout(async()=>{
      try {
        const proxy=location.protocol==='https:'&&!PREVIEW;
        const answer=await lookupBooks(query,controller.signal,{preview:PREVIEW,proxy});
        if(!controller.signal.aborted){setResults(answer.books);setSearchState(answer.status);}
      } catch {if(!controller.signal.aborted)setSearchState('offline');}
    },900);
    return()=>{clearTimeout(timer);controller.abort();};
  },[query,manual,retry]);
  const chooseBook=b=>{setTitle(b.title);setAuthor(b.author);setPages(String(b.pages||''));setCover(b.coverUrl);setManual(true);};
  const openManual=()=>{setTitle(query.trim()||title);setAuthor('');setPages('');setCover(null);setManual(true);};
  const days=due&&due>=tkey()?buildReadingDays(preset,new Set(selected.map(d=>parseDate(d).getTime())),getToday(),parseDate(due)):[];
  const p=Number(pages),s=Number(start||0),valid=Number.isInteger(p)&&Number.isInteger(s)&&p>s&&s>=0;
  const save=()=>{if(!readers.some(r=>r.id===assigned&&!r.archived)){setMsg('Choose who is reading this book first.');return;}if(!title.trim()||!valid||!days.length){setMsg('Enter a title, valid page counts and at least one reading day.');return;}onSave({readerId:assigned,title:title.trim(),author:author.trim(),coverUrl,totalPages:p,startingPage:s,dueDate:due,preset,readingDays:days,basePPD:Math.ceil((p-s)/days.length)});};
  const messages={loading:'Searching for your book…',empty:'No matching books found. Try another title.',offline:'Book search is temporarily unavailable. Try again or add it manually.', 'sample-offline':'Live search is unavailable in this preview. These are sample results only.', 'sample-no-match':'No live matches. These are sample results for testing.'};
  return <div style={shell}><TopBar title="New book" onBack={onBack}/><div style={body}>
    <p style={{fontFamily:T.heading,fontSize:19,fontStyle:'italic',color:C.secondary,marginBottom:22}}>Tell us about your book and we'll handle the math.</p><ReaderSelect readers={readers} value={assigned} onChange={setAssigned}/>
    {!manual?<>
      <Field label="Search for your book"><PaceInput value={query} onChange={e=>{setQuery(e.target.value);setResults([]);setSearchState(e.target.value.trim().length>=2?'loading':'idle')}} placeholder="Type a title…" autoComplete="off"/></Field>
      {messages[searchState]&&<p role="status" style={{...small,marginBottom:10}}>{messages[searchState]}</p>}
      {results.map((b,i)=><button key={b.id+'-'+i} onClick={()=>chooseBook(b)} style={{display:'flex',alignItems:'center',gap:12,width:'100%',textAlign:'left',padding:12,background:C.surface,color:C.charcoal,border:`1px solid ${C.border}`,borderRadius:12,marginBottom:6,cursor:'pointer'}}>
        {b.coverUrl?<img alt="" src={b.coverUrl} style={{width:34,height:48,objectFit:'cover',borderRadius:4}} onError={e=>{e.currentTarget.style.display='none'}}/>:<div style={{width:34,height:48,flexShrink:0,display:'flex',alignItems:'center',justifyContent:'center',background:C.paper,borderRadius:4}}><IconLogo size={18}/></div>}
        <div style={{minWidth:0}}><strong>{b.title}</strong><div style={small}>{[b.author,b.pages?`${b.pages} pages`:'Page count needed'].filter(Boolean).join(' · ')}</div><div style={{...small,fontSize:11,marginTop:3}}>{b.source}</div></div>
      </button>)}
      {['offline','sample-offline'].includes(searchState)&&<button style={linkStyle} onClick={()=>setRetry(v=>v+1)}>Try search again</button>}
      <button style={{...linkStyle,display:'block'}} onClick={openManual}>Add a book manually</button>
    </>:<>
      <Card>{coverUrl&&<img alt="Book cover" src={coverUrl} style={{width:48,height:70,objectFit:'cover',borderRadius:5,marginBottom:12}} onError={e=>{e.currentTarget.style.display='none'}}/>}
      <Field label="Book title"><PaceInput value={title} onChange={e=>setTitle(e.target.value)}/></Field>
      <Field label="Author (optional)"><PaceInput value={author} onChange={e=>setAuthor(e.target.value)}/></Field>
      <Field label="Total pages"><PaceInput type="number" min="1" value={pages} onChange={e=>setPages(e.target.value)}/></Field>
      <p style={{...small,marginTop:-10,marginBottom:12}}>Check the page count against your edition.</p>
      <Field label="Pages already read (optional)"><PaceInput type="number" min="0" value={start} onChange={e=>setStart(e.target.value)}/></Field>
      <button style={linkStyle} onClick={()=>{setManual(false);setQuery('')}}>Search for a different book</button></Card>
      <ScheduleFields {...{due,setDue,preset,setPreset,selected,setSelected}}/>
      {days.length>0&&valid&&<Card style={{background:C.goldLight,textAlign:'center'}}><div style={small}>Estimated pace</div><div style={{fontSize:44,color:C.teal,fontWeight:600}}>{Math.ceil((p-s)/days.length)}</div><div style={{fontFamily:T.heading,fontSize:19}}>pages per day · {days.length} reading days</div></Card>}
      <BtnPrimary onClick={save}>{assigned===ME?"See my reading plan →":`See ${findReader(readers,assigned).name}’s reading plan →`}</BtnPrimary>
    </>}
    <BtnSecondary onClick={onBack}>Cancel</BtnSecondary></div><AppModal message={msg} onConfirm={()=>setMsg(null)}/></div>
}
function Upcoming({book}) {
  const [expanded,setExpanded]=useState(false);const entries=[];let page=book.pagesRead;
  const days=book.readingDays.filter(d=>d>=tkey());const targets=new Map(forecast(book,tkey(),true).map(e=>[e.d,e.count]));const horizon=expanded?30:7;
  for(let i=0;i<horizon;i++){const date=getToday();date.setDate(date.getDate()+i);const d=dkey(date);if(d>book.dueDate||page>=book.totalPages)break;const scheduled=days.includes(d);const count=scheduled?Math.min(book.totalPages-page,targets.get(d)||0):0;entries.push({d,count,from:page+1,to:page+count,scheduled});page+=count;}
  return <Card><div style={heading}>Your reading plan</div><p style={{...small,margin:'4px 0 10px'}}>Estimated targets adapt as you read.</p>{entries.length?entries.map(e=><div key={e.d} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,padding:'12px 0',borderBottom:`1px solid ${C.border}`}}><div><div style={{fontSize:13,fontWeight:500}}>{e.d===tkey()?'Today':fmtShort(parseDate(e.d))}</div>{e.count>0&&<div style={small}>Pages {e.from}–{e.to}</div>}</div><span style={{...small,color:e.count?C.teal:C.secondary}}>{e.count?`${e.count} pages`:isClosed(book,e.d)?'Day closed':e.scheduled?'Reading done':'Rest day'}</span></div>):<p style={small}>Choose a new finish date to see your upcoming plan.</p>}<button style={linkStyle} onClick={()=>setExpanded(v=>!v)}>{expanded?'Show 7 days':'Show up to 30 days'}</button></Card>
}
function CloseReadingPanel({book,onClose,onCancel}) {
  const today=tkey(), goal=dailyGoal(book),read=book.dailyTotals[today]||0,short=Math.max(0,goal-read),future=book.readingDays.filter(d=>d>today);
  const [strategy,setStrategy]=useState(future.length?'spread':'extend');
  const outcome=readingCloseOutcome(goal,read,book.totalPages-book.pagesRead,future.length,book.basePPD);
  const chosen=closeReading(book,today,outcome.celebrate?'spread':strategy), plan=forecast(chosen),next=plan[0];
  if(outcome.celebrate){
    const extra=Math.max(0,read-goal);
    const title=extra?'Great work — beyond today’s goal.':outcome.met?'Good job — goal met.':outcome.nextPace<book.basePPD?'You’re still ahead.':'You’re still on track.';
    const message=outcome.onPace?(outcome.nextPace<book.basePPD?'You’re ahead of schedule. Keep it up!':'You’re on track. Keep it up!'):'You met today’s goal. Keep that steady pace going.';
    return <Card style={{border:`1px solid ${C.border}`,animation:'fadeSlideUp 250ms ease-out',textAlign:'center'}}>
      <div style={{margin:'4px auto 10px'}}><IconStatusAhead size={36}/></div>
      <div style={heading}>{title}</div><p style={{...small,margin:'8px 0 18px'}}>{message}</p>
      <div style={{background:C.sageBg,borderRadius:14,padding:16,marginBottom:12}}><div style={small}>PAGES READ TODAY</div><strong style={{fontSize:38,color:C.teal}}>{read}</strong><p style={{...small,margin:'4px 0 0'}}>{extra?`${extra} page${extra===1?'':'s'} beyond today’s goal of ${goal}.`:outcome.met?`Today’s goal: ${goal} pages. Complete.`:`Today’s goal was ${goal} pages. Your finish date is still within reach.`}</p></div>
      {next&&<div style={{textAlign:'left',padding:'8px 0 14px'}}><div style={small}>NEXT READING DAY · {fmtShort(parseDate(next.d))}</div><div style={{fontSize:24,fontWeight:600,color:C.teal,marginTop:4}}>{next.count} pages</div><p style={{...small,margin:'4px 0 0'}}>Finish date stays the same: {fmtShort(parseDate(book.dueDate))}.</p></div>}
      <BtnPrimary onClick={()=>onClose('spread')}>Close today’s reading</BtnPrimary><BtnSecondary onClick={onCancel}>Keep reading instead</BtnSecondary>
    </Card>;
  }
  const options=future.length?[['spread','Spread it out','Share the remaining pages across your scheduled reading days.'],['catch','Catch up next reading day','Read the extra pages on your next scheduled day, then let Pace adapt.'],['extend','Give yourself more time','Add one reading day and move your finish date.']]:[['extend','Give yourself more time','Add one reading day after your finish date.'],['spread','Close without changing the date','You can choose a new finish date when you are ready.']];
  return <Card style={{border:`1px solid ${C.gold}`,animation:'fadeSlideUp 250ms ease-out'}}><div style={{...heading,textAlign:'center'}}>{read?'Every page counts.':'A fresh start tomorrow.'}</div><p style={{...small,textAlign:'center',margin:'6px 0 16px'}}>{read?'You made progress today. Here’s what your plan could look like.':'Some days don’t go to plan. Let’s make room for the rest.'}</p><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:16}}><div><div style={small}>Pages read today</div><strong style={{fontSize:30,color:C.teal}}>{read}</strong></div><div><div style={small}>Pages to carry forward</div><strong style={{fontSize:30,color:short?C.terra:C.teal}}>{short}</strong></div></div><div style={section}>Find your pace</div>{options.map(([k,title,desc])=><button key={k} aria-pressed={strategy===k} onClick={()=>setStrategy(k)} style={{display:'block',width:'100%',textAlign:'left',marginBottom:8,padding:13,borderRadius:14,border:`${strategy===k?2:1}px solid ${strategy===k?C.teal:C.border}`,background:strategy===k?C.sageBg:C.surface,color:C.charcoal,fontFamily:T.body}}><strong style={{fontSize:14}}>{strategy===k?'✓  ':''}{title}</strong><div style={{...small,marginTop:4}}>{desc}</div></button>)}<div style={{background:C.goldLight,borderRadius:14,padding:16,marginTop:16}}><div style={small}>YOUR ADJUSTED PACE</div>{next?<><div style={{fontSize:34,fontWeight:600,color:C.teal,margin:'6px 0'}}>{goal} → {next.count}</div><p style={small}>pages on {fmtShort(parseDate(next.d))} · {plan.length} reading day{plan.length===1?'':'s'} left</p><p style={{...small,marginTop:4}}>{book.totalPages-book.pagesRead} pages remaining in the book.</p><p style={{...small,marginTop:4}}>{chosen.dueDate===book.dueDate?'Finish date stays the same.':`New finish date: ${fmtShort(parseDate(chosen.dueDate))}.`}</p>{plan.slice(0,5).map(e=><div key={e.d} style={{display:'flex',justifyContent:'space-between',gap:8,borderTop:`1px solid ${C.border}`,padding:'8px 0',fontSize:13}}><span>{fmtShort(parseDate(e.d))}</span><strong>{e.count} pages</strong></div>)}{plan.length>5&&<p style={small}>Plus {plan.length-5} more scheduled reading days.</p>}</>:<p style={{...small,marginTop:8}}>No reading days remain. {book.totalPages-book.pagesRead} pages are still left. You can choose a new finish date later.</p>}</div><BtnPrimary onClick={()=>onClose(strategy)}>Close today’s reading</BtnPrimary><BtnSecondary onClick={onCancel}>Keep reading instead</BtnSecondary></Card>
}
function readingLogDelta(book,n,mode,finishing=false) {
  const left=book.totalPages-book.pagesRead;
  if(left<=0)return 0;
  if(finishing)return left;
  if(!Number.isInteger(n)||n<=0)return 0;
  if(mode==='endpage')return n<=book.totalPages?Math.max(0,n-1-book.pagesRead):0;
  return Math.min(n,left);
}
function Tracker({book,onUpdate,onBack,onDelete,readers,onTransfer,onQuickLog,onCloseDay}) {
  const [transfer,setTransfer]=useState(readerId(book));
  useEffect(()=>setTransfer(readerId(book)),[book.readerId]);
  const [mode,setMode]=useState(()=>{try{return localStorage.getItem(PREVIEW?'pace_demo_log_mode':'pace_log_mode')==='pages'?'pages':'endpage'}catch{return 'endpage'}}),[val,setVal]=useState(''),[date,setDate]=useState(tkey),[lastToday,setLastToday]=useState(tkey),[msg,setMsg]=useState(null),[notice,setNotice]=useState(''),[undo,setUndo]=useState(null),[editing,setEditing]=useState(false),[confirm,setConfirm]=useState(null);
  const [closing,setClosing]=useState(false);
  const [total,setTotal]=useState(String(book.totalPages)),[start,setStart]=useState(String(book.startingPage||0)),[due,setDue]=useState(book.dueDate),[preset,setPreset]=useState(book.preset||'daily'),[selected,setSelected]=useState(book.readingDays.filter(d=>d>=tkey()));
  const today=tkey(),done=isFinished(book),scheduled=book.readingDays.includes(today),overdue=book.dueDate<today,remaining=todayRemaining(book),left=book.totalPages-book.pagesRead,goal=dailyGoal(book),read=book.dailyTotals[today]||0,closed=isClosed(book,today);
  useEffect(()=>{if(lastToday!==today){setDate(d=>mode==='endpage'||d===lastToday?today:d);setLastToday(today);setClosing(false)}},[today,lastToday,mode]);
  useEffect(()=>{if(!undo)return;const t=setTimeout(()=>setUndo(null),4000);return()=>clearTimeout(t)},[undo]);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),1800);return()=>clearTimeout(t)},[notice]);
  const changeMode=m=>{setMode(m);setVal('');if(m==='endpage')setDate(today);try{localStorage.setItem(PREVIEW?'pace_demo_log_mode':'pace_log_mode',m)}catch{}};
  const remove=i=>{const e=book.log[i];onUpdate(b=>reconcile(b,b.log.filter((_,j)=>j!==i)));setUndo({e,i});};
  const restore=()=>{const {e,i}=undo;if(book.pagesRead+e.pages>book.totalPages){setMsg('This entry would exceed the book’s total pages.');setUndo(null);return;}onUpdate(b=>{const entries=[...b.log];entries.splice(Math.min(i,entries.length),0,e);return reconcile(b,entries)});setUndo(null)};
  const openEdit=()=>{setClosing(false);setTotal(String(book.totalPages));setStart(String(book.startingPage||0));setDue(overdue?'':book.dueDate);setPreset(book.preset||'daily');setSelected(book.readingDays.filter(d=>d>=today));setEditing(true)};
  const saveEdit=()=>{const t=Number(total),s=Number(start),logged=book.log.reduce((a,e)=>a+e.pages,0);if(!Number.isInteger(t)||!Number.isInteger(s)||s<0||t<1||s>=t||s+logged>t){setMsg('Page counts must be whole numbers and include all existing reading entries.');return;}let next=reconcile(book,book.log,s,t);if(!isFinished(next)){if(!due||due<today){setMsg('Choose a finish date today or later.');return;}const changed=due!==book.dueDate||preset!==book.preset||(preset==='custom'&&selected.join()!==book.readingDays.filter(d=>d>=today).join())||book.paused;if(changed){next=makePlan(next,due,preset,selected);if(!next){setMsg('Select at least one upcoming reading day.');return;}}}onUpdate(next);setEditing(false);setClosing(false);setNotice('Book updated')};
  const pause=()=>setConfirm({message:'Pause this book? Your reading history stays with you. Choose a new plan when you resume.',action:()=>{onUpdate(b=>{const past=b.readingDays.filter(d=>d<today||d===today&&isClosed(b,today)),goalHistory={...b.goalHistory};past.forEach(d=>{if(goalHistory[d]==null)goalHistory[d]=dailyGoal(b,d)});return {...b,paused:true,readingDays:past,goalHistory,catchUp:null}});setConfirm(null)}});
  const pct=Math.round(book.pagesRead/book.totalPages*100);
  return <div style={shell}><TopBar title={book.title} onBack={onBack} rightAction={<button style={linkStyle} onClick={openEdit}>Edit</button>}/><div style={body}><ReaderTag reader={findReader(readers,readerId(book))}/>{book.author&&<p style={{...small,marginBottom:10}}>by {book.author}</p>}{editing&&<Card><div style={heading}>Update book details</div><Field label="Total pages"><PaceInput type="number" value={total} onChange={e=>setTotal(e.target.value)}/></Field><Field label="Starting page"><PaceInput type="number" value={start} onChange={e=>setStart(e.target.value)}/></Field>{!done&&<ScheduleFields {...{due,setDue,preset,setPreset,selected,setSelected}}/>}<BtnPrimary onClick={saveEdit}>Save changes</BtnPrimary><BtnSecondary onClick={()=>setEditing(false)}>Cancel</BtnSecondary></Card>}
  <Card style={{textAlign:'center',padding:'14px 15px',background:done||closed&&!book.paused||scheduled&&!remaining&&!overdue&&!book.paused?C.sageBg:book.paused||!scheduled&&!overdue?C.surface:overdue?C.terraBg:"#2C5F5D",color:!done&&!book.paused&&scheduled&&remaining&&!overdue?'white':C.charcoal,border:0}}>{done?<><div style={{animation:"pageFan 600ms ease-out",overflow:"hidden"}}><BookmarkProgress pct={100} size={42}/></div><div style={{fontFamily:T.heading,fontSize:28,marginTop:8}}>You reached the final page.</div>{book.completedDate&&<p style={small}>Finished {fmtShort(parseDate(book.completedDate))}</p>}</>:book.paused?<><div style={heading}>A little pause.</div><p style={small}>Your progress is right here when you're ready.</p><BtnPrimary onClick={openEdit}>Resume and choose a plan</BtnPrimary></>:overdue?<><div style={{fontSize:12,color:C.terra}}>Past due</div><div style={{fontSize:40,fontWeight:600}}>{left}</div><p style={small}>pages left</p><button style={linkStyle} onClick={openEdit}>Choose a new finish date</button></>:closed?<><div style={{...heading,color:C.teal}}>Reading wrapped up.</div><div style={{fontSize:38,fontWeight:600,color:C.teal,marginTop:6}}>{read}</div><p style={{...small,margin:'4px 0 8px'}}>pages read today · {goal} planned</p><p style={small}>{forecast(book)[0]?`Next reading: ${fmtShort(parseDate(forecast(book)[0].d))} · ${forecast(book)[0].count} pages`:'No reading days left. Choose a new finish date when ready.'}</p><BtnSecondary onClick={()=>{onUpdate(b=>reopenReading(b,today));setNotice('Today’s reading reopened')}}>Reopen today’s reading</BtnSecondary>{!forecast(book).length&&<button style={linkStyle} onClick={openEdit}>Choose a new finish date</button>}</>:!scheduled?<><div style={heading}>A day to rest.</div><p style={small}>Read a few extra pages if you feel like it.</p></>:<><div style={{fontSize:12,textTransform:'uppercase',letterSpacing:'.06em'}}>{remaining?'Read today’s pages':'Today’s reading done'}</div><div style={{fontSize:44,fontWeight:600,lineHeight:1.2,marginTop:4}}>{remaining}</div><div style={{fontFamily:T.heading,fontSize:21,fontStyle:'italic'}}>pages {remaining?'to go':'left today'}</div><div style={{fontSize:13,marginTop:10}}>{remaining?`${read} of ${goal} pages read · p. ${book.pagesRead+1} – ${book.pagesRead+remaining}`:read>goal?`${read-goal} pages ahead — tomorrow’s goal is a little lighter.`:'Exactly on pace. Nice work.'}</div></>}</Card>
  {!done&&!closed&&!book.paused&&<div className="v-actions" style={{marginBottom:12}}><VButton icon="plus" onClick={onQuickLog}>Log reading</VButton>{scheduled&&!overdue&&<VButton variant="text" icon="check" onClick={onCloseDay}>Done for today</VButton>}</div>}
  {notice&&<p role="status" style={{...small,color:C.teal,marginBottom:10}}>{notice}</p>}
  <Card><div style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center',flexWrap:'wrap'}}><Status book={book}/><span style={small}>Due {fmtShort(parseDate(book.dueDate))}</span></div><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginTop:16}}><div><p style={small}>Pages left</p><strong style={{fontSize:28}}>{left}</strong></div><div><p style={small}>Read so far</p><strong style={{fontSize:28,color:C.teal}}>{book.pagesRead}</strong></div></div><div style={{height:5,background:C.border,borderRadius:4,marginTop:12}}><div style={{height:5,borderRadius:4,width:`${pct}%`,background:spineColorFor(book.id),transition:'width .5s'}}/></div><div style={{...small,textAlign:'right',marginTop:5}}>{pct}% complete</div><Divider/><div style={small}>Days of steady reading · {streaks(book).current} in a row</div><div style={{display:'flex',gap:5,marginTop:12}}>{Array.from({length:7},(_,i)=>{const dt=getToday();dt.setDate(dt.getDate()-6+i);const d=dkey(dt),g=historicalGoal(book,d),got=book.dailyTotals[d]||0,planned=book.readingDays.includes(d),hit=planned&&g>0&&got>=g,partial=got>0&&!hit;return <div key={d} title={`${d}: ${got} pages${planned?` of ${g}`:' · rest day'}`} aria-label={`${d}: ${hit?'Goal met':partial?'Reading logged':planned?'No reading logged':'Rest day'}`} style={{flex:1,aspectRatio:'1',borderRadius:'50%',border:`1px solid ${hit||d===today?C.teal:C.border}`,background:hit?"#2C5F5D":partial?C.goldLight:C.paper,color:hit?'white':partial?C.charcoal:C.secondary,display:'grid',placeItems:'center',fontSize:11}}>{DAYS[dt.getDay()]}{!planned&&!got?' ·':''}</div>})}</div><p style={{...small,marginTop:8}}>Teal: goal met · Gold: reading logged · Dot: rest day</p><p style={small}>Goal-met streak: {streaks(book,true).current} scheduled days</p></Card>
  {!done&&!book.paused&&<details className="v-details"><summary>Reading plan <G name="down" size={17}/></summary><Upcoming book={book}/></details>}
  <details className="v-details"><summary>Reading history ({book.log.length}) <G name="down" size={17}/></summary>{book.log.length===0?<p style={small}>No entries yet — log your first pages above.</p>:book.log.map((e,i)=>({e,i})).reverse().map(({e,i})=><div key={e.id||i} style={{display:'flex',alignItems:'center',gap:8,padding:'12px 0',borderBottom:`1px solid ${C.border}`}}><div style={{flex:1,fontSize:14}}>{e.date===today?'Today':fmtShort(parseDate(e.date))}<div style={small}>{e.ts}{e.bookmarkPage?` · ended on p.${e.bookmarkPage}`:e.endPage?` · read through p.${e.endPage}`:''}</div></div><strong style={{color:C.teal,fontSize:14}}>+{e.pages} pages</strong><button aria-label="Remove this reading entry" style={linkStyle} onClick={()=>remove(i)}>×</button></div>)}
  </details><details className="v-details"><summary>Book options <G name="more" size={19}/></summary><Card style={{padding:13}}><ReaderSelect readers={readers} value={transfer} onChange={setTransfer} includeArchived label="Move to reader"/>{transfer!==readerId(book)&&<BtnSecondary onClick={()=>{onTransfer(transfer);setNotice('Book moved to '+findReader(readers,transfer).name)}}>Move book and reading history</BtnSecondary>}<p style={{...small,margin:0}}>Moving a book keeps its reading plan, log and progress together.</p></Card>{!done&&!book.paused&&<BtnSecondary onClick={pause}>Pause book</BtnSecondary>}{!done&&book.paused&&<BtnSecondary onClick={openEdit}>Resume book</BtnSecondary>}<BtnSecondary onClick={()=>{onUpdate(b=>({...b,archived:!b.archived}));onBack()}}>{book.archived?'Return to shelf':'Archive book'}</BtnSecondary><button style={{...linkStyle,color:C.terra,width:'100%',marginTop:8}} onClick={onDelete}>Remove book</button></details>
  </div>{undo&&<div role="status" style={{position:'fixed',bottom:'calc(20px + var(--pace-safe-bottom, 0px))',left:'50%',transform:'translateX(-50%)',width:'calc(100% - 40px)',maxWidth:440,padding:14,borderRadius:14,background:C.charcoal,color:C.paper,display:'flex',justifyContent:'space-between',zIndex:150,fontSize:13}}>Removed {undo.e.pages} pages <button style={{...linkStyle,color:C.gold,padding:0}} onClick={restore}>Undo</button></div>}<AppModal message={msg||confirm?.message} cancelLabel={confirm?'Cancel':null} confirmLabel={confirm?(confirm.label||'Pause'):'OK'} onConfirm={()=>{if(confirm)confirm.action();else setMsg(null)}} onCancel={()=>setConfirm(null)}/></div>
}
function exportCalendar(books,time,selected=EVERYONE,readerName="") {
  const eligible=books.filter(b=>!b.paused&&!b.archived&&!isFinished(b));
  const days=[...new Set(eligible.flatMap(b=>b.readingDays.filter(d=>d>=tkey()&&!isClosed(b,d))))].sort();
  if(!days.length)return false;
  const compact=d=>d.replaceAll('-','');
  const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z/,'Z');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Pace//Reading Planner//EN','CALSCALE:GREGORIAN'];
  for(const d of days){const day=compact(d),hhmm=time.replace(':','');const finish=parseDate(d);finish.setHours(Number(time.slice(0,2)),Number(time.slice(3))+15,0,0);const end=compact(dkey(finish))+'T'+String(finish.getHours()).padStart(2,'0')+String(finish.getMinutes()).padStart(2,'0')+'00';lines.push('BEGIN:VEVENT',`UID:pace-reading-${selected===EVERYONE?'':selected+'-'}${day}@pace.local`,`DTSTAMP:${stamp}`,`DTSTART:${day}T${hhmm}00`,`DTEND:${end}`,`SUMMARY:Pace - ${selected===EVERYONE?'Read today’s pages':readerName.replace(/[\r\n,;\\]/g,' ')+'’s reading'}`,'DESCRIPTION:Open Pace for your current adaptive reading target.','BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:One page at a time.','END:VALARM','END:VEVENT');}
  lines.push('END:VCALENDAR');const url=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/calendar'}));const a=document.createElement('a');a.href=url;a.download='pace-reading-reminders.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
}
function Stats({books,allBooks,readers,selectedReaderId,onSelectReader,onManageReaders,onImport,dark,onTheme}) {
  const [reminderTime,setReminderTime]=useState("19:00");
  const [pending,setPending]=useState(null),[msg,setMsg]=useState(null);
  const logs=books.flatMap(b=>b.log||[]),done=books.filter(isFinished),totals={};logs.forEach(e=>totals[e.date]=(totals[e.date]||0)+e.pages);
  const range=n=>Array.from({length:n},(_,i)=>{const d=getToday();d.setDate(d.getDate()-(n-1-i));const key=dkey(d);return {key,day:DAYS[d.getDay()],n:totals[key]||0}});
  const week=range(7),sum=a=>a.reduce((s,x)=>s+x.n,0),peak=Math.max(1,...week.map(x=>x.n));const month=todayMonth();
  const stat=(label,value,sub)=><Card style={{padding:14,margin:0}}><div style={small}>{label}</div><div style={{fontSize:28,fontWeight:600,color:C.teal,margin:'6px 0'}}>{value}</div><div style={small}>{sub}</div></Card>;
  return <div style={shell}><div style={{padding:'24px 20px 0',display:'flex',alignItems:'center',gap:10}}><IconLogo size={24}/><span style={heading}>Reading stats</span></div><div style={body}><ReaderPicker readers={readers} selected={selectedReaderId} onSelect={onSelectReader} onManage={onManageReaders} stats/>{selectedReaderId===EVERYONE&&readers.some(r=>r.archived)&&<p style={small}>Everyone includes archived readers’ reading history.</p>}<Card style={{background:"#2C5F5D",border:0,color:'white'}}><div style={{fontSize:12,opacity:.8}}>Pages read this week</div><div style={{fontSize:40,fontWeight:600,marginTop:8}}>{sum(week)}</div><div style={{fontFamily:T.heading,fontSize:19,fontStyle:'italic'}}>One page at a time.</div></Card><Card><div style={heading}>Reading rhythm</div><p style={{...small,marginBottom:12}}>Last seven days</p><div style={{display:'flex',alignItems:'end',gap:8,height:115}}>{week.map((w,i)=><div key={w.key} style={{flex:1,textAlign:'center',fontSize:10,color:C.secondary}}><div>{w.n}</div><div style={{height:Math.max(3,w.n/peak*80),background:i===6?C.gold:C.teal,borderRadius:5,margin:'4px 0'}}/><div>{w.day}</div></div>)}</div></Card><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>{stat('Books finished',done.length,'All time')}{stat('Best steady reading',Math.max(0,...books.map(b=>streaks(b).best)),'Scheduled days with reading')}{stat('Best goal-met streak',Math.max(0,...books.map(b=>streaks(b,true).best)),'Scheduled days meeting target')}{stat('Reading days',Object.keys(totals).filter(d=>totals[d]>0).length,'Calendar days with reading')}{stat('Average pages/day',Math.round(sum(week)/7),'Last 7 days')}{stat('Average pages/day',Math.round(sum(range(30))/30),'Last 30 days')}{stat('Pages this month',Object.entries(totals).filter(([d])=>d.startsWith(month)).reduce((s,[,n])=>s+n,0),'Logged pages')}{stat('Total pages read',books.reduce((s,b)=>s+b.pagesRead,0),`${logs.length} reading sessions`)}{stat('Finished on time',done.length?`${Math.round(100*done.filter(b=>b.completedDate&&b.completedDate<=b.dueDate).length/done.length)}%`:'—','Of finished books')}{stat('Most productive day',(()=>{const a=Array(7).fill(0);logs.forEach(e=>a[parseDate(e.date).getDay()]+=e.pages);return Math.max(...a)>0?['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][a.indexOf(Math.max(...a))]:'—'})(),'All time')}</div><div style={section}>Finished books</div>{done.length?done.slice().sort((a,b)=>(b.completedDate||'').localeCompare(a.completedDate||'')).map(b=><Card key={b.id} style={{display:'flex',alignItems:'center',gap:12}}>{b.coverUrl&&<img src={b.coverUrl} alt="" style={{width:40,height:58,objectFit:'cover',borderRadius:5}}/>}<div style={{flex:1}}>{selectedReaderId===EVERYONE&&<ReaderTag reader={findReader(readers,readerId(b))}/>}<div style={{...heading,fontSize:20}}>{b.title}</div><p style={small}>{b.totalPages} pages {b.completedDate?`· ${fmtShort(parseDate(b.completedDate))}`:''}</p></div><span style={{...small,color:b.completedDate&&b.completedDate<=b.dueDate?C.sage:C.secondary}}>{b.completedDate?b.completedDate<=b.dueDate?'On time':'After due date':'Date unknown'}</span><BookmarkProgress pct={100} size={20}/></Card>):<p style={small}>Your finished books will find a home here.</p>}<div style={section}>Reading reminders</div><p style={small}>Export upcoming reading days to your calendar with a reminder. Choose a time that works for you. Re-export after changing your reading plan; existing calendar events will not update automatically.</p><Field label="Reminder time"><PaceInput type="time" value={reminderTime} onChange={e=>setReminderTime(e.target.value)}/></Field><BtnSecondary onClick={()=>{if(!reminderTime||!exportCalendar(books.filter(b=>!findReader(readers,readerId(b)).archived),reminderTime,selectedReaderId,findReader(readers,selectedReaderId).name))setMsg("Choose a reminder time and add at least one upcoming reading day.")}}>Export calendar reminders (.ics)</BtnSecondary><div style={section}>Appearance</div><BtnSecondary onClick={()=>onTheme(!dark)}>{dark?'Use light appearance':'Use dark appearance'}</BtnSecondary><div style={section}>Your data</div><p style={small}>Pace stores all readers and books on this device. Backups always include every reader and book, even when you are viewing one reader. Export before switching phones or clearing your browser.</p><BtnSecondary onClick={()=>exportBooksToFile(allBooks,readers)}>Export backup (.json)</BtnSecondary><label style={{display:'block',textAlign:'center',padding:14,border:`1.5px solid ${C.teal}`,borderRadius:16,marginTop:8,color:C.teal,cursor:'pointer'}}>Import backup<input type="file" accept="application/json,.json" style={{display:'block',width:'100%',marginTop:8,fontSize:12}} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)importBooksFromFile(f,b=>b===null?setMsg('That file is not a valid Pace backup.'):setPending(b))}}/></label></div><AppModal message={pending?`Replace all ${allBooks.length} current books and ${readers.length} reader profiles with ${pending.books.length} books and ${pending.readers.length} readers from this backup? Export your current data first if needed.`:msg} confirmLabel={pending?'Replace all data':'OK'} cancelLabel={pending?'Cancel':null} onCancel={()=>setPending(null)} onConfirm={()=>{if(pending){onImport(pending);setMsg(`Imported ${pending.books.length} books and ${pending.readers.length} readers.`);setPending(null)}else setMsg(null)}}/></div>
}
function todayMonth(){return tkey().slice(0,7)}

function PlanScreen({ book, onStart, onBack, reader }) {
  return (
    <div style={{ minHeight:"var(--pace-screen-height, 100vh)", background:C.paper, display:"flex", flexDirection:"column", minWidth:0 }}>
      <TopBar title="" onBack={onBack} />
      <div style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"0 28px" }}>
        <IconLogo size={48} />
        <div style={{ fontFamily:T.heading, fontSize:17, color:C.secondary, marginTop:24, marginBottom:8, letterSpacing:".02em" }}>
          {reader.id===ME?"Your daily reading goal":`${reader.name}’s daily reading goal`}
        </div>
        <div style={{ fontFamily:T.body, fontSize:72, fontWeight:600, color:C.teal, lineHeight:1, marginBottom:4 }}>
          {book.basePPD}
        </div>
        <div style={{ fontFamily:T.heading, fontSize:22, color:C.secondary, marginBottom:28, fontStyle:"italic" }}>pages per day</div>

        <Card style={{ width:"100%", textAlign:"center", background:C.goldLight, border:`1px solid ${C.gold}` }}>
          <div style={{ fontFamily:T.body, fontSize:13, color:C.charcoal, lineHeight:1.7 }}>
            {book.startingPage > 0 && <><strong>{book.totalPages - book.startingPage}</strong> pages remaining · </>}
            <strong>{book.readingDays.length}</strong> reading days ·
            finish by <strong>{fmtShort(parseDate(book.dueDate))}</strong>
          </div>
          {book.startingPage > 0 && (
            <div style={{ fontFamily:T.body, fontSize:12, color:C.secondary, marginTop:6 }}>
              Starting from p.{book.startingPage} of {book.totalPages}
            </div>
          )}
          <div style={{ fontFamily:T.heading, fontSize:15, color:C.secondary, marginTop:6, fontStyle:"italic" }}>
            One page at a time.
          </div>
        </Card>
      </div>
      <div style={{ padding:"16px 20px 24px" }}>
        <BtnPrimary onClick={onStart}>Begin tracking</BtnPrimary>
        <BtnSecondary onClick={onBack} style={{ marginTop:10 }}>Adjust plan</BtnSecondary>
      </div>
    </div>
  );
}


function BottomNav({ tab, onTab }) {
  const tabs = [
    { key:"shelf", icon:<IconShelf size={22} />, label:"Shelf" },
    { key:"stats", icon:<IconHistory size={22} />, label:"Stats" },
  ];
  return (
    <div style={{
      position:"fixed", bottom:0, left:"50%", transform:"translateX(-50%)",
      width:"100%", maxWidth:480,
      background:C.surface, borderTop:`1px solid ${C.border}`,
      display:"flex", zIndex:100,
      paddingBottom:"var(--pace-safe-bottom, 0px)",
      paddingLeft:"var(--pace-safe-left, 0px)", paddingRight:"var(--pace-safe-right, 0px)",
    }}>
      {tabs.map(t => (
        <button key={t.key} onClick={() => onTab(t.key)} style={{
          flex:1, padding:"10px 0 8px", background:"none", border:"none", cursor:"pointer",
          display:"flex", flexDirection:"column", alignItems:"center", gap:3,
          color: tab === t.key ? C.teal : C.secondary,
          transition:"color .15s",
        }}>
          <span style={{ color: tab === t.key ? C.teal : C.secondary, display:"flex" }}>
            {t.icon}
          </span>
          <span style={{ fontFamily:T.body, fontSize:10, fontWeight: tab===t.key ? 600 : 400, letterSpacing:".04em" }}>
            {t.label.toUpperCase()}
          </span>
        </button>
      ))}
    </div>
  );
}

// ─── ROOT ─────────────────────────────────────────────────────────────────────
function CloudPanel({sync,library,onBack,onManageReaders,onMyShelf}) {
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[profileChoice,setProfileChoice]=useState('');
  const linked=library.readers.find(r=>r.id===sync.linkedReaderId&&!r.archived);
  useEffect(()=>setProfileChoice(linked?.id||''),[sync.session?.user.id,linked?.id]);
  const size=new Blob([JSON.stringify(library)]).size;
  const sessions=library.books.reduce((n,b)=>n+b.log.length,0);
  const r=sync.review;
  return <div style={shell}><TopBar title="Cloud & storage" onBack={onBack}/><div style={body}>
    <Card><div style={heading}>Your reading library</div><p style={small}>All readers on this device</p><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginTop:16}}>{[['Readers',library.readers.length],['Books',library.books.length],['Reading sessions',sessions],['Local library size',(size/1000).toFixed(1)+' KB']].map(([k,v])=><div key={k}><div style={small}>{k}</div><strong style={{color:C.teal,fontSize:22}}>{v}</strong></div>)}</div><BtnSecondary onClick={()=>exportBooksToFile(library.books,library.readers)}>Export complete backup</BtnSecondary></Card>
    <Card><div style={heading}>Family cloud sync</div><p role="status" style={{...small,color:C.teal,overflowWrap:'anywhere'}}>{sync.status}</p>{sync.last&&<p style={small}>Last successful sync: {new Date(sync.last).toLocaleString()}</p>}
    {!sync.available?<p style={small}>Cloud connection is disabled in this Design Lab. Sample changes stay on this device.</p>:!sync.session?<><p style={small}>Optional. Sign in with your approved parent account to connect the shared library. Your existing reading data stays on this device until you choose what to sync.</p><Field label="Email"><PaceInput type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></Field><Field label="Password"><PaceInput type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></Field><BtnPrimary onClick={()=>{if(!sync.busy&&email&&password){sync.signIn(email,password);setPassword('')}}}>{sync.busy?'Signing in…':'Sign in'}</BtnPrimary></>:<><p style={{...small,overflowWrap:'anywhere'}}>Signed in as {sync.session.user.email}</p>{!r&&<BtnPrimary onClick={()=>{if(!sync.busy)(sync.active?sync.sync():sync.connect())}}>{sync.busy?'Checking…':sync.active?'Sync now':'Connect family library'}</BtnPrimary>}<BtnSecondary onClick={()=>{if(!sync.busy)sync.signOut()}}>Sign out (keep local data)</BtnSecondary></>}
    </Card>
    {sync.session&&sync.active&&!r&&<Card><div style={heading}>My reader profile</div><p style={small}>{linked?`Your account opens ${linked.name}’s bookshelf by default.`:"Choose the reader that represents you. Your login will remember it across devices."}</p><Field label="My reader"><select value={profileChoice} onChange={e=>setProfileChoice(e.target.value)} style={{width:"100%",padding:12,fontSize:16,fontFamily:T.body,color:C.charcoal,background:C.surface,border:`1px solid ${C.border}`,borderRadius:14,marginBottom:12}}><option value="">Choose a reader…</option>{library.readers.filter(r=>!r.archived).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></Field><BtnPrimary onClick={()=>{if(profileChoice&&!sync.busy&&!sync.profileBusy)sync.linkReader(profileChoice)}}>{sync.profileBusy?"Linking…":linked?.id===profileChoice&&linked?"Confirm my reader":"Link my reader"}</BtnPrimary>{sync.profileMessage&&<p role="status" style={small}>{sync.profileMessage}</p>}{linked&&<BtnSecondary onClick={onMyShelf}>Go to my bookshelf</BtnSecondary>}<BtnSecondary onClick={onManageReaders}>Add or rename readers</BtnSecondary><p style={{...small,marginTop:12}}>Choose your own profile, not the other parent’s. You can still switch to Everyone or any of your children’s shelves. This preference does not change family access permissions.</p></Card>}
    {r&&<Card style={{border:`1px solid ${C.gold}`}}><div style={heading}>{r.remote===null?'Start your family library':'Review both libraries'}</div><p style={small}>{r.remote===null?'No cloud library exists yet. Upload only a test library during preview.':'Pace will not merge or replace different libraries automatically. Export both copies before choosing which to keep.'}</p><p style={small}>On this device: {library.books.length} books · {library.readers.length} readers</p>{r.remote&&<p style={small}>In the cloud: {r.remote.books.length} books · {r.remote.readers.length} readers</p>}
    <BtnSecondary onClick={()=>sync.download(library,'local-copy')}>Download local copy</BtnSecondary>{r.remote&&<BtnSecondary onClick={()=>sync.download(r.remote,'cloud-copy')}>Download cloud copy</BtnSecondary>}
    {r.remote&&<BtnPrimary onClick={()=>{if(!sync.busy&&window.confirm('Replace the library on this device with the cloud copy? Export your local backup first.'))sync.resolve('cloud')}}>Use cloud library on this device</BtnPrimary>}
    <BtnSecondary onClick={()=>{if(!sync.busy&&window.confirm(r.remote?'Replace the shared cloud library for everyone? Export both copies first.':'Upload this device’s library to the cloud?'))sync.resolve('local')}}>{r.remote?'Replace cloud with this device':'Upload this device’s library'}</BtnSecondary><button style={{...linkStyle,width:'100%'}} onClick={sync.cancel}>Cancel — keep both copies</button></Card>}
    <p style={small}>Cloud preview: changes sync while connected and the app is open. Offline reading changes remain local; reopen this screen to review conflicts. Signing out does not erase this device's reading history.</p>
  </div></div>;
}
// ─── PACE 3 · MOBILE DESIGN SYSTEM ────────────────────────────────────────────
const ICONS={today:'M3 10l9-7 9 7v11h-6v-7H9v7H3z',library:'M4 4h4v16H4z M10 4h4v16h-4z M16 5l3-1 4 15-3 1z',insights:'M4 20V12h3v8 M10 20V4h3v16 M16 20V8h3v12 M3 20h18',settings:'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M10 2h4l1 3 3 1 3 3-2 3 1 3-3 3-3-1-2 4h-4l-1-3-3-1-3-3 2-3-1-3 3-3 3 1z',plus:'M12 5v14 M5 12h14',chevron:'M9 18l6-6-6-6',down:'M6 9l6 6 6-6',check:'M5 12l4 4L19 6',cloud:'M6 18a4 4 0 1 1 0-8 6 6 0 0 1 11.5-1A4.5 4.5 0 1 1 19 18z',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3a4 4 0 0 1 0 8',book:'M12 5v16 M12 5C9 3 5 3 2 5v14c3-2 7-2 10 0 3-2 7-2 10 0V5c-3-2-7-2-10 0',more:'M5 12h.01 M12 12h.01 M19 12h.01',close:'M6 6l12 12 M18 6L6 18',search:'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M16 16l5 5',calendar:'M3 5h18v16H3z M3 10h18 M7 2v6 M17 2v6',download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',moon:'M20 15A9 9 0 1 1 9 3a8 8 0 0 0 11 12',upload:'M12 15V3 M7 8l5-5 5 5 M4 16v5h16v-5'};
function G({name,size=20}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name==='more'?3:1.7} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]||ICONS.book}/></svg>}
function VButton({children,onClick,icon,variant='primary',label,disabled=false,type='button'}) {return <button className={'v-btn v-'+variant} aria-label={label} disabled={disabled} type={type} onClick={onClick}>{icon&&<G name={icon} size={17}/>} {children}</button>}
function Cover({book,large=false}) {const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[book.coverUrl]);return <div className={'v-cover '+(large?'v-cover-large':'')} style={{'--cover-tone':spineColorFor(book.id)}}>{book.coverUrl&&!failed?<img src={book.coverUrl} alt="" loading="lazy" onError={()=>setFailed(true)}/>:<div className="v-cover-fallback"><G name="book" size={large?25:17}/>{large&&<span>{book.title}</span>}</div>}</div>}
function Meter({value,max=100,kind=''}){const pct=max>0?Math.max(0,Math.min(100,100*value/max)):0;return <div className={'v-meter '+kind} role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><i style={{width:pct+'%'}}/></div>}
function VHeader({title,readers,selected,onSelect,onSettings,sync,stats=false}) {
 const selectedProfile=readers.find(r=>r.id===selected);
 return <header className="v-header"><div className="v-brand" aria-label="Pace"><IconLogo size={25}/><span>pace.</span></div><div className="v-header-actions">{!PREVIEW&&<button className={'v-sync '+(sync?.review?'v-warning':'')} aria-label={'Cloud: '+sync?.status} title={sync?.status} onClick={onSettings}><G name="cloud" size={20}/>{sync?.status==='Synced'&&<span/>}{sync?.review&&<b>!</b>}</button>}<label className="v-reader"><span className="v-avatar-wrap">{selectedProfile?<ReaderAvatar reader={selectedProfile} size={25}/>:<G name="users" size={18}/>}</span><select aria-label="Choose reader" value={selected} onChange={e=>onSelect(e.target.value)}>{readers.filter(r=>stats||!r.archived).map(r=><option key={r.id} value={r.id}>{r.name}{r.archived?' (archived)':''}</option>)}<option value={EVERYONE}>Everyone</option></select><G name="down" size={14}/></label></div></header>
}
function VNav({tab,onTab}) {return <nav className="v-nav" aria-label="Main navigation">{[['today','Today'],['shelf','Library'],['stats','Insights'],['settings','Settings']].map(([id,label])=><button key={id} aria-current={tab===id?'page':undefined} onClick={()=>onTab(id)}><span><G name={id==='shelf'?'library':id==='stats'?'insights':id} size={21}/></span>{label}</button>)}</nav>}
function Sheet({title,children,onClose}) {
 const ref=useRef(null);useEffect(()=>{const d=ref.current;d.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=old;if(d.open)d.close()}},[]);
 return <dialog ref={ref} className="v-sheet" aria-label={title} onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose()}}}><div className="v-handle"/><div className="v-sheet-head"><h2>{title}</h2><VButton variant="icon" icon="close" label="Close panel" onClick={onClose}/></div>{children}</dialog>
}
function logReadingEntry(book,n,mode,date,finishing=false){
 const today=tkey(),d=finishing||mode==='endpage'?today:date;
 if(!Number.isInteger(n)||n<=0||!d||d>today||isFinished(book)||isClosed(book,today))return {error:'Enter a valid reading amount and date.'};
 const delta=readingLogDelta(book,n,mode,finishing);
 if(delta<=0||delta>book.totalPages-book.pagesRead)return {error:mode==='endpage'?('Enter the next unread page, from '+(book.pagesRead+2)+' to '+book.totalPages+'. If you read the last page, choose Finished book.'):'Enter a positive number of pages.'};
 const e={id:globalThis.crypto?.randomUUID?.()||String(Date.now()),date:d,pages:delta,ts:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),mode,endPage:mode==='endpage'?(finishing?book.totalPages:n-1):null,...(mode==='endpage'&&!finishing?{bookmarkPage:n}:{})};
 return {delta,book:reconcile({...book,goalHistory:book.readingDays.includes(d)&&d===today?{...book.goalHistory,[d]:dailyGoal(book,d)}:book.goalHistory},[...book.log,e])}
}
function QuickLog({book,readers,onSave,onClose}) {
 const [mode,setMode]=useState(()=>{try{return localStorage.getItem(PREVIEW?'pace_v3_demo_log_mode':'pace_log_mode')==='pages'?'pages':'endpage'}catch{return 'endpage'}}),[amount,setAmount]=useState(''),[date,setDate]=useState(tkey),[error,setError]=useState(''),[finishing,setFinishing]=useState(false);
 const delta=readingLogDelta(book,Number(amount),mode),left=book.totalPages-book.pagesRead;
 const change=m=>{setMode(m);setAmount('');setError('');if(m==='endpage')setDate(tkey());try{localStorage.setItem(PREVIEW?'pace_v3_demo_log_mode':'pace_log_mode',m)}catch{}};
 function save(finish=false){const result=logReadingEntry(book,finish?book.totalPages:Number(amount),finish?'endpage':mode,date,finish);if(result.error){setError(result.error);return}onSave(result.book,result.delta)}
 return <Sheet title="Log reading" onClose={onClose}><div className="v-log-book"><Cover book={book}/><div><strong>{book.title}</strong><p>{findReader(readers,readerId(book)).name} · {book.pagesRead} of {book.totalPages} pages</p></div></div><form onSubmit={e=>{e.preventDefault();save()}}><div className="v-segments" aria-label="Logging method">{[['endpage','Ended on page'],['pages','Pages read']].map(([id,l])=><button type="button" key={id} onClick={()=>change(id)} aria-pressed={mode===id}>{l}</button>)}</div>{mode==='pages'&&<Field label="Reading date"><PaceInput type="date" max={tkey()} value={date} onChange={e=>setDate(e.target.value)} required/></Field>}<Field label={mode==='endpage'?'Next unread page':'Pages read'}><PaceInput type="number" inputMode="numeric" placeholder={mode==='endpage'?String(book.pagesRead+1):'e.g. 10'} min={1} step={1} value={amount} onChange={e=>{setAmount(e.target.value);setError('')}} required/></Field>{mode==='endpage'&&<p className="v-muted">Enter the page you’ll start on next. That page is not counted as read.</p>}<div className="v-log-total"><span>Pages to add</span><strong>+{delta}</strong></div>{error&&<p role="alert" className="v-error">{error}</p>}<VButton type="submit" icon="check" disabled={!delta} >Save reading</VButton></form>{mode==='endpage'&&<div className="v-finish">{finishing?<><p>Log the remaining {left} pages and finish this book?</p><div className="v-actions"><VButton onClick={()=>save(true)}>Finish book</VButton><VButton variant="secondary" onClick={()=>setFinishing(false)}>Cancel</VButton></div></>:<VButton variant="text" onClick={()=>setFinishing(true)}>Finished book</VButton>}</div>}</Sheet>
}
function VBookRow({book,reader,onOpen,onLog,onCloseDay}) {
 const remain=todayRemaining(book),done=isFinished(book),closed=isClosed(book),scheduled=book.readingDays.includes(tkey()),overdue=book.dueDate<tkey(),pct=Math.round(book.pagesRead/book.totalPages*100);
 const caption=done?'Finished':book.paused?'Paused':closed?'Done for today':overdue?'Past due':scheduled?(remain?remain+' pages left today':'Goal met'):'Rest day';
 return <article className="v-book-row"><button className="v-book-main" onClick={onOpen}><Cover book={book}/><div className="v-book-text">{reader&&<span className="v-reader-caption">{reader.name}</span>}<strong>{book.title}</strong><span>{book.pagesRead} / {book.totalPages} pages</span><Meter value={book.pagesRead} max={book.totalPages}/><span className="v-caption-row"><span>{pct}% complete</span><span className={overdue&&!done?'v-warning':''}>{caption}</span></span></div><G name="chevron" size={17}/></button>{!done&&!closed&&!book.paused&&(onLog||onCloseDay)&&<div className="v-row-actions">{onLog&&<VButton icon="plus" onClick={onLog}>Log reading</VButton>}{onCloseDay&&scheduled&&!overdue&&<VButton variant="text" icon="check" onClick={onCloseDay}>Done for today</VButton>}</div>}</article>
}
function VFamily({readers,books,onSelect}){return <section className="v-panel v-family"><h2>Family reading</h2>{readers.filter(r=>!r.archived).map(r=>{const d=readerDay(books.filter(b=>readerId(b)===r.id));return <button className="v-family-row" key={r.id} onClick={()=>onSelect(r.id)}><ReaderAvatar reader={r} size={34}/><div><strong>{r.name}</strong><span>{d.scheduled?d.read+' / '+d.target+' pages':d.extra?d.extra+' pages logged':'No reading planned'}</span>{d.scheduled>0&&<Meter value={d.read} max={d.target}/>}</div><span className={d.goalMet?'v-good':''}>{d.goalMet?<G name="check" size={18}/>:d.remaining?d.remaining+' left':d.closed?'Done':'Rest'}<G name="chevron" size={15}/></span></button>})}</section>}
function TodayV3({books,allBooks,readers,selected,onSelect,onOpen,onLog,onCloseDay,onAdd,onLibrary}) {
 const active=books.filter(b=>!b.archived&&!b.paused&&!isFinished(b)),d=readerDay(books),ordered=[...active].sort((a,b)=>Number(todayRemaining(b)>0)-Number(todayRemaining(a)>0)||a.dueDate.localeCompare(b.dueDate)),main=ordered.filter(b=>!isClosed(b)&&b.readingDays.includes(tkey())&&b.dueDate>=tkey()),other=ordered.filter(b=>!main.includes(b)),[expanded,setExpanded]=useState(false);
 const status=d.overdue?'Review past-due books':d.goalMet?'Goal met':d.closed?'Done for today':d.remaining?'In progress':d.extra?'Reading logged':'Rest day';
 return <main className="v-page"><p className="v-date">{getToday().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</p><div className="v-title-row"><h1>Today’s reading</h1><VButton variant="icon" icon="plus" label="Add book" onClick={onAdd}/></div><section className="v-hero"><div className="v-hero-top"><span>{selected===EVERYONE?'Family target':selected===ME?'Daily target':findReader(readers,selected).name+'’s target'}</span><span className="v-status"><i/>{status}</span></div><div className="v-hero-number">{d.remaining}<span> pages left</span></div><Meter value={d.read} max={d.target} kind="gold"/><div className="v-hero-bottom"><span>{d.scheduled?d.read+' of '+d.target+' planned pages':'No pages scheduled today'}</span>{d.extra>0&&<span>+{d.extra} extra</span>}</div></section>{selected===EVERYONE&&readers.filter(r=>!r.archived).length>1&&<VFamily readers={readers} books={allBooks} onSelect={onSelect}/>}<div className="v-title-row v-section-title"><h2>{main.length?'Continue reading':'Your books'}</h2><VButton variant="text" onClick={onLibrary}>View library <G name="chevron" size={14}/></VButton></div>{(main.length?main:other.slice(0,2)).map(b=><VBookRow key={b.id} book={b} reader={selected===EVERYONE?findReader(readers,readerId(b)):null} onOpen={()=>onOpen(b.id)} onLog={()=>onLog(b.id)} onCloseDay={()=>onCloseDay(b.id)}/>)}{main.length>0&&other.length>0&&<><VButton variant="text" onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide other books':'Other active books ('+other.length+')'} <G name="down" size={15}/></VButton>{expanded&&other.map(b=><VBookRow key={b.id} book={b} reader={selected===EVERYONE?findReader(readers,readerId(b)):null} onOpen={()=>onOpen(b.id)} onLog={()=>onLog(b.id)} onCloseDay={()=>onCloseDay(b.id)}/>)}</>}{!active.length&&<div className="v-empty"><G name="book" size={34}/><h2>No active books</h2><p>Add a book to start your next reading journey.</p><VButton icon="plus" onClick={onAdd}>Add book</VButton></div>}</main>
}
function LibraryV3({books,readers,selected,onOpen,onAdd}){
 const [filter,setFilter]=useState('reading'),[query,setQuery]=useState('');
 const groups={reading:books.filter(b=>!b.archived&&!isFinished(b)&&!b.paused),finished:books.filter(b=>!b.archived&&isFinished(b)),paused:books.filter(b=>!b.archived&&b.paused&&!isFinished(b)),archived:books.filter(b=>b.archived)};
 const list=groups[filter].filter(b=>(b.title+' '+(b.author||'')).toLowerCase().includes(query.toLowerCase().trim()));
 return <main className="v-page"><div className="v-title-row"><h1>Library</h1><VButton icon="plus" onClick={onAdd}>Add book</VButton></div><div className="v-search"><G name="search"/><input aria-label="Search library" placeholder="Find a book" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="v-segments v-library-filters">{[['reading','Reading'],['finished','Finished'],['paused','Paused'],['archived','Archived']].map(([id,l])=><button key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{l} <span>{groups[id].length}</span></button>)}</div>{list.length?<div className="v-book-grid">{list.map(b=><button className="v-grid-book" key={b.id} onClick={()=>onOpen(b.id)}><Cover book={b} large/><strong>{b.title}</strong>{selected===EVERYONE&&<small>{findReader(readers,readerId(b)).name}</small>}<Meter value={b.pagesRead} max={b.totalPages}/><span>{Math.round(100*b.pagesRead/b.totalPages)}% read</span></button>)}</div>:<div className="v-empty"><G name="library" size={33}/><h2>{query?'No matching books':'No '+(filter==='reading'?'active':filter)+' books'}</h2>{filter==='reading'&&!query&&<VButton icon="plus" onClick={onAdd}>Add a book</VButton>}</div>}</main>
}
function InsightsV3({books}){
 const [period,setPeriod]=useState(7),[more,setMore]=useState(false);const logs=books.flatMap(b=>b.log||[]),totals={};logs.forEach(e=>totals[e.date]=(totals[e.date]||0)+e.pages);const range=n=>Array.from({length:n},(_,i)=>{const d=getToday();d.setDate(d.getDate()-(n-1-i));return {key:dkey(d),day:DAYS[d.getDay()],n:totals[dkey(d)]||0}}),week=range(period),sum=a=>a.reduce((s,x)=>s+x.n,0),peak=Math.max(1,...week.map(x=>x.n)),done=books.filter(isFinished),month=tkey().slice(0,7);
 const stat=(label,value,sub)=><div className="v-stat" key={label}><span>{label}</span><strong>{value}</strong>{sub&&<small>{sub}</small>}</div>;
 return <main className="v-page"><div className="v-title-row"><h1>Insights</h1></div><div className="v-segments">{[[7,'7 days'],[30,'30 days']].map(([n,l])=><button key={n} aria-pressed={n===period} onClick={()=>setPeriod(n)}>{l}</button>)}</div><section className="v-panel v-insights"><span className="v-muted">Pages logged · last {period} days</span><div className="v-insight-number">{sum(week)} <span>pages</span></div><div className="v-chart" role="img" aria-label={week.map(x=>x.key+': '+x.n+' pages').join('; ')}>{week.map((w,i)=><div key={w.key} title={w.key+': '+w.n+' pages'}>{period===7&&<small>{w.n}</small>}<i className={i===period-1?'last':''} style={{height:Math.max(w.n?5:2,w.n/peak*90)+'px'}}/>{(period===7||i%5===0||i===period-1)&&<small>{period===7?w.day:w.key.slice(-2)}</small>}</div>)}</div></section><div className="v-stat-grid">{stat('Books finished',done.length,'All time')}{stat('Daily average',Math.round(sum(week)/period),'Last '+period+' days')}{stat('Best reading streak',Math.max(0,...books.map(b=>streaks(b).best)),'Scheduled days')}{stat('Reading days',Object.keys(totals).filter(d=>totals[d]>0).length,'All time')}{more&&<>{stat('Goal-met streak',Math.max(0,...books.map(b=>streaks(b,true).best)),'Scheduled days')}{stat('Pages this month',Object.entries(totals).filter(([d])=>d.startsWith(month)).reduce((s,[,n])=>s+n,0))}{stat('Total pages read',books.reduce((s,b)=>s+b.pagesRead,0),logs.length+' sessions')}{stat('Finished on time',done.length?Math.round(100*done.filter(b=>b.completedDate&&b.completedDate<=b.dueDate).length/done.length)+'%':'—')}{stat('Most productive day',(()=>{const a=Array(7).fill(0);logs.forEach(e=>a[parseDate(e.date).getDay()]+=e.pages);return Math.max(...a)>0?['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][a.indexOf(Math.max(...a))]:'—'})())}</>}</div><VButton variant="text" onClick={()=>setMore(v=>!v)}>{more?'Show less':'More statistics'} <G name="down" size={15}/></VButton><h2 className="v-section-title">Finished books</h2>{done.length?done.slice().sort((a,b)=>(b.completedDate||'').localeCompare(a.completedDate||'')).map(b=><div className="v-finished-row" key={b.id}><Cover book={b}/><div><strong>{b.title}</strong><p>{b.totalPages} pages · {b.completedDate?fmtShort(parseDate(b.completedDate)):'Date unknown'}</p></div><G name="check"/></div>):<p className="v-muted">Completed books will appear here.</p>}</main>
}
function SettingsV3({library,sync,selected,onManage,onCloud,onImport,theme,onTheme,onReset}){
 const [time,setTime]=useState('19:00'),[pending,setPending]=useState(null),[msg,setMsg]=useState(null),[panel,setPanel]=useState(null);const {books,readers}=library;
 const row=(icon,label,sub,click)=><button className="v-setting-row" onClick={click}><G name={icon}/><span><strong>{label}</strong><small>{sub}</small></span><G name="chevron" size={17}/></button>;
 return <main className="v-page"><div className="v-title-row"><h1>Settings</h1></div><div className="v-panel v-settings"><h2>Family & account</h2>{row('users','Manage readers',readers.filter(r=>!r.archived).length+' active readers',onManage)}{row('cloud','Cloud & storage',PREVIEW?'Disabled in Design Lab':sync.status,onCloud)}</div><div className="v-panel v-settings"><h2>Preferences</h2><div className="v-setting-row v-setting-static"><G name="moon"/><span><strong>Appearance</strong><small>Light, dark or system</small></span></div><div className="v-segments">{[['system','System'],['light','Light'],['dark','Dark']].map(([id,l])=><button key={id} aria-pressed={theme===id} onClick={()=>onTheme(id)}>{l}</button>)}</div>{row('calendar','Reading reminders','Export upcoming days to calendar',()=>setPanel('calendar'))}</div><div className="v-panel v-settings"><h2>Your data</h2>{row('download','Export backup','All readers, books and reading history',()=>exportBooksToFile(books,readers))}{row('upload','Import backup',PREVIEW?'Sample workspace only':'Replace this device’s library',()=>setPanel('import'))}{PREVIEW&&row('settings','Reset demo','Restore sample books and profiles',()=>setPanel('reset'))}</div><p className="v-muted">Pace 3.0 {PREVIEW?'· Design Lab':''}{PREVIEW?' · Sample data stays on this device.':''}</p>{panel&&<Sheet title={panel==='calendar'?'Reading reminders':panel==='import'?'Import backup':'Reset demo'} onClose={()=>{setPanel(null);setPending(null);setMsg(null)}}>{panel==='calendar'?<><p className="v-muted">Export upcoming reading days to your calendar. Re-export after changing a plan; existing events do not update automatically.</p><Field label="Reminder time"><PaceInput type="time" value={time} onChange={e=>setTime(e.target.value)}/></Field><VButton onClick={()=>{if(!time||!exportCalendar(booksForReader(books,readers,selected).filter(b=>!findReader(readers,readerId(b)).archived),time,selected,findReader(readers,selected).name))setMsg('Choose a time and at least one upcoming reading day.');else setPanel(null)}}>Export reminders (.ics)</VButton></>:panel==='import'?<><p className="v-muted">A backup replaces all readers and books in this workspace. Export a copy first.</p>{!pending?<PaceInput aria-label="Choose a Pace backup" type="file" accept="application/json,.json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)importBooksFromFile(f,b=>{if(b){setPending(b);setMsg(null)}else setMsg('That file is not a valid Pace backup.')})}}/>:<><p>Replace with {pending.books.length} books and {pending.readers.length} readers?</p><VButton onClick={()=>{onImport(pending);setPending(null);setPanel(null)}}>Replace data</VButton></>}</>:<><p className="v-muted">Erase changes made in this Design Lab and reload sample data? Your real Pace library is not affected.</p><VButton onClick={()=>{onReset();setPanel(null)}}>Reset sample data</VButton></>}{msg&&<p role="alert" className="v-error">{msg}</p>}</Sheet>}</main>
}

export default function App() {
  const [saveError,setSaveError]=useState(false);
  const themeKey=PREVIEW?'pace_v3_demo_theme':'pace_theme';
  const [theme,setTheme]=useState(()=>{try{const v=localStorage.getItem(themeKey);return ['dark','light','system'].includes(v)?v:'system'}catch{return 'system'}});
  useEffect(()=>{const media=window.matchMedia('(prefers-color-scheme: dark)');const apply=()=>{const dark=theme==='dark'||theme==='system'&&media.matches;document.documentElement.dataset.paceDark=String(dark);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#192622':'#f7f6f1')};apply();media.addEventListener?.('change',apply);try{localStorage.setItem(themeKey,theme)}catch{}return()=>media.removeEventListener?.('change',apply)},[theme]);
  const [screen,setScreen]=useState("shelf");
  const [tab,setTab]=useState("today");
  const [quickId,setQuickId]=useState(null),[closeId,setCloseId]=useState(null),[toast,setToast]=useState('');
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),2800);return()=>clearTimeout(t)},[toast]);
  const [library,setLibrary]=useState(loadLibrary);
  const {books,readers}=library;
  const sync=useCloudLibrary({library,enabled:!PREVIEW,saveError:saveError||loadFailed,validate:validateLibraryPayload,applyLibrary:next=>{if(!saveLibrary(next))return false;setLibrary(next);return true;}});
  const setBooks=updater=>setLibrary(prev=>({...prev,books:typeof updater==='function'?updater(prev.books):updater}));
  const [selectedReaderId,setSelectedReaderId]=useState(()=>selectedReader(readers));
  const linkedReader=sync.session?readers.find(r=>r.id===sync.linkedReaderId&&!r.archived):null;
  const defaultReader=linkedReader?.id||(sync.session?EVERYONE:ME);
  useEffect(()=>{setSelectedReaderId(sync.session?defaultReader:selectedReader(readers));},[sync.session?.user.id,linkedReader?.id,sync.active]);
  const currentReaderId=selectedReaderId===EVERYONE||readers.some(r=>r.id===selectedReaderId&&(tab==='stats'||!r.archived))?selectedReaderId:defaultReader;
  const visibleBooks=booksForReader(books,readers,currentReaderId,tab==='stats');
  const chooseReader=id=>setSelectedReaderId(id);
  useEffect(()=>{try{localStorage.setItem(SELECTED_READER_STORE,currentReaderId)}catch{}},[currentReaderId]);
  const [readerBack,setReaderBack]=useState("shelf");
  const [curId,         setCurId]         = useState(null);
  const [pendingBook,   setPendingBook]   = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false); // replaces window.confirm()

  useEffect(() => setSaveError(!saveLibrary(library)), [library]);

  // Re-render at local midnight, and when iOS resumes a suspended app.
  // This state only invalidates the UI; it never changes stored books.
  const [, setTodayKey] = useState(tkey);
  useEffect(() => {
    let midnightTimer;
    const refreshToday = () => {
      const now = new Date();
      setTodayKey(dkey(now));
      const nextMidnight = new Date(now);
      nextMidnight.setHours(24, 0, 0, 0);
      clearTimeout(midnightTimer);
      midnightTimer = setTimeout(refreshToday, nextMidnight.getTime() - now.getTime() + 50);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshToday();
    };
    refreshToday();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", refreshToday);
    window.addEventListener("pageshow", refreshToday);
    return () => {
      clearTimeout(midnightTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", refreshToday);
      window.removeEventListener("pageshow", refreshToday);
    };
  }, []);

  const curBook  = books.find(b => b.id === curId);
  const colorIdx = books.findIndex(b => b.id === curId);

  const handleSaveBook = data => {
    const book = { ...data, id:"b"+(globalThis.crypto?.randomUUID?.()||Date.now()), pagesRead:data.startingPage||0, log:[], dailyTotals:{} };
    setPendingBook(book);
    setScreen("plan");
  };

  const handleStartTracker = () => {
    setBooks(prev => [...prev, pendingBook]);
    if(currentReaderId!==EVERYONE)chooseReader(readerId(pendingBook));
    setCurId(pendingBook.id);
    setPendingBook(null);
    setScreen("track");
  };

  const handleUpdateBook = updated => setBooks(prev => prev.map(b => b.id===curId ? (typeof updated==='function'?updated(b):updated) : b));

  const handleDeleteBook = () => setConfirmDelete(true);

  const confirmDeleteBook = () => {
    setBooks(prev => prev.filter(b => b.id !== curId));
    setCurId(null);
    setScreen("shelf");
    setTab("shelf");
    setConfirmDelete(false);
  };

  const handleImportBooks = (imported) => {loadFailed=false;setLibrary(imported);chooseReader(imported.readers.some(r=>r.id===defaultReader&&!r.archived)?defaultReader:sync.session?EVERYONE:ME);};
  const handleSaveReader=(id,name,color)=>{
    const newId=id||'r'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2));
    setLibrary(prev=>({...prev,readers:id?prev.readers.map(r=>r.id===id?{...r,name,color}:r):[...prev.readers,{id:newId,name,color,archived:false}]}));
    if(!id)chooseReader(newId);
  };
  const handleArchiveReader=(id,archived)=>{
    if(id===ME)return;
    setLibrary(prev=>({...prev,readers:prev.readers.map(r=>r.id===id?{...r,archived}:r)}));
    if(archived&&selectedReaderId===id)chooseReader(defaultReader===id?EVERYONE:defaultReader);
  };
  const handleTransfer=id=>{
    if(!readers.some(r=>r.id===id&&!r.archived))return;
    handleUpdateBook(b=>({...b,readerId:id}));
    if(currentReaderId!==EVERYONE)chooseReader(id);
  };

  const handleTab = (t) => { if(t!=='stats'&&readers.some(r=>r.id===selectedReaderId&&r.archived))chooseReader(defaultReader);setTab(t); setScreen("shelf"); };

  // Each screen starts at the top, without resetting scroll during logging.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen, tab, curId]);

  const showNav=screen==="shelf";
  const openBook=id=>{setCurId(id);setScreen('track')};
  const addBook=()=>{setPendingBook(null);setScreen('add')};
  const openCloud=()=>{setScreen('cloud')};
  const manageReaders=()=>{setReaderBack('shelf');setScreen('readers')};
  const quickBook=books.find(b=>b.id===quickId),closeBook=books.find(b=>b.id===closeId);
  const resetDemo=()=>{if(!PREVIEW)return;loadFailed=false;setLibrary({books:sampleBooks().map(migrateBook),readers:sampleReaders()});chooseReader('demo-liam');setToast('Sample data restored')};
  return (
    <>
      {saveError&&<div role="alert" style={{padding:12,background:C.terraBg,color:C.charcoal,fontSize:13}}>Pace could not save your data. Export a backup from Settings before closing.</div>}
      {PREVIEW&&<div className="v-lab">Design Lab · sample data only</div>}
      {showNav&&<VHeader readers={readers} selected={currentReaderId} onSelect={chooseReader} onSettings={openCloud} sync={sync} stats={tab==='stats'}/>}
      {screen==="cloud"&&<CloudPanel sync={sync} library={library} onBack={()=>setScreen("shelf")} onManageReaders={()=>{setReaderBack("cloud");setScreen("readers")}} onMyShelf={()=>{chooseReader(defaultReader);setTab("shelf");setScreen("shelf")}}/>}
      {screen==="track"&&!curBook&&<div style={body}><Card><p style={small}>This book is no longer in the current library.</p><BtnPrimary onClick={()=>setScreen("shelf")}>Return to library</BtnPrimary></Card></div>}
      {showNav&&tab==='today'&&<TodayV3 key={currentReaderId} books={visibleBooks} allBooks={books} readers={readers} selected={currentReaderId} onSelect={chooseReader} onOpen={openBook} onLog={setQuickId} onCloseDay={setCloseId} onAdd={addBook} onLibrary={()=>handleTab('shelf')}/>}
      {showNav&&tab==='shelf'&&<LibraryV3 books={visibleBooks} readers={readers} selected={currentReaderId} onOpen={openBook} onAdd={addBook}/>}
      {showNav&&tab==='stats'&&<InsightsV3 books={visibleBooks}/>}
      {showNav&&tab==='settings'&&<SettingsV3 library={library} sync={sync} selected={currentReaderId} onManage={manageReaders} onCloud={openCloud} onImport={handleImportBooks} theme={theme} onTheme={setTheme} onReset={resetDemo}/>}
      {screen === "readers" && <ReadersScreen readers={readers} books={books} onSave={handleSaveReader} onArchive={handleArchiveReader} onBack={()=>setScreen(readerBack)}/>}
      {screen === "add" && (
        <AddBook draft={pendingBook} readers={readers} defaultReaderId={currentReaderId===EVERYONE?(linkedReader?.id||(sync.session?"":ME)):currentReaderId} onSave={handleSaveBook} onBack={()=>{setPendingBook(null);setScreen("shelf")}} />
      )}
      {screen === "plan" && pendingBook && (
        <PlanScreen book={pendingBook} reader={findReader(readers,readerId(pendingBook))} onStart={handleStartTracker} onBack={()=>setScreen("add")} />
      )}
      {screen === "track" && curBook && (
        <Tracker book={curBook} readers={readers} onTransfer={handleTransfer} onUpdate={handleUpdateBook} onBack={()=>setScreen("shelf")} onDelete={handleDeleteBook} colorIdx={colorIdx} onQuickLog={()=>setQuickId(curId)} onCloseDay={()=>setCloseId(curId)} />
      )}
      {showNav&&<VNav tab={tab} onTab={handleTab}/>}
      {quickBook&&<QuickLog key={quickBook.id} book={quickBook} readers={readers} onClose={()=>setQuickId(null)} onSave={(updated,delta)=>{setBooks(prev=>prev.map(b=>b.id===quickBook.id?updated:b));setQuickId(null);setToast(isFinished(updated)?'Book finished!':'+'+delta+' pages logged')}}/>}
      {closeBook&&<Sheet title="Done reading for today" onClose={()=>setCloseId(null)}><p className="v-muted" style={{marginBottom:10}}>{closeBook.title} · {findReader(readers,readerId(closeBook)).name}</p><CloseReadingPanel book={closeBook} onClose={strategy=>{setBooks(prev=>prev.map(b=>b.id===closeBook.id?closeReading(b,tkey(),strategy):b));setCloseId(null);setToast('Reading wrapped up for today')}} onCancel={()=>setCloseId(null)}/></Sheet>}
      {toast&&<div role="status" className="v-toast">{toast}</div>}
      <AppModal
        message={confirmDelete ? `Remove "${curBook?.title}" from your shelf?` : null}
        confirmLabel="Remove" cancelLabel="Cancel"
        onConfirm={confirmDeleteBook}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

