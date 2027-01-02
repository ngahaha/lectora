import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const main = document.querySelector('#main');
const rail = document.querySelector('#rail');
const shell = document.querySelector('.shell');
const mobileNav = document.querySelector('#mobile-nav');
const mobileHeader = document.querySelector('.mobile-header');
const mobileViewport = window.matchMedia('(max-width: 750px)');
const modal = document.querySelector('#word-dialog');
const wordForm = document.querySelector('#word-form');
const toast = document.querySelector('#toast');
const KEY = 'lectora-v1-local';
const modes = { parallel: 'Parallel', russian: 'Russian only', english: 'English only', reveal: 'Reveal translation', study: 'Study' };
const defaultState = () => ({ settings:{size:19,theme:'light',mode:'parallel',libraryView:'cards'}, words:[], notes:{}, completed:{}, recent:{}, recentAt:{}, hiddenRecent:{} });
let storageOK = true;
let state = defaultState();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  state = { ...state, ...saved, settings:{ ...state.settings, ...saved.settings } };
} catch { storageOK = false; }
if (!Array.isArray(state.words)) state.words = [];
for (const k of ['notes','completed','recent','recentAt','hiddenRecent']) if (!state[k] || typeof state[k] !== 'object') state[k] = {};
if (!modes[state.settings.mode]) state.settings.mode = 'parallel';
state.settings.size = Math.min(32,Math.max(14,Number(state.settings.size)||19));

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); storageOK = true; }
  catch { storageOK = false; flash('Browser storage is unavailable. Changes are temporary.'); }
}
function flash(message) {
  toast.textContent = message; toast.classList.add('visible');
  clearTimeout(flash.timer); flash.timer=setTimeout(()=>toast.classList.remove('visible'),3200);
}
function el(tag, attrs={}, ...children) {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)) {
    if(value===undefined||value===null||value===false) continue;
    if(key==='class') node.className=value;
    else if(key==='text') node.textContent=value;
    else if(key.startsWith('on') && typeof value==='function') node.addEventListener(key.slice(2),value);
    else if(key==='disabled'||key==='hidden'||key==='checked') node[key]=Boolean(value);
    else node.setAttribute(key,String(value));
  }
  for(const child of children.flat(Infinity)) {
    if(child===null||child===undefined||child===false) continue;
    node.append(child instanceof Node?child:document.createTextNode(String(child)));
  }
  return node;
}
function btn(text, fn, cls='secondary', attrs={}) {
  return el('button',{type:'button',class:cls,onclick:fn,...attrs},text);
}
function badge(t) { return t?el('span',{class:'badge'},t):null; }
function heading(title, description) {
  return el('div',{class:'page-heading'},el('h1',{},title),description?el('p',{class:'muted'},description):null);
}
function notice(text, className='') { return el('div',{class:'notice '+className,role:className==='error'?'alert':'status'},text); }
function loading(text) { main.replaceChildren(el('p',{class:'muted',role:'status'},text)); }
function errorView(message) {
  main.replaceChildren(heading('Unable to load','Your Bubble site and database have not been changed.'),notice(message,'error'),btn('Try again',()=>render(),'primary'));
}
function applySettings() {
  document.body.classList.toggle('theme-dark',state.settings.theme==='dark');
  document.documentElement.style.setProperty('--reader-size',state.settings.size+'px');
}
applySettings();

const WORK_FIELDS='id,ru_title,en_title,ru_author,en_author,difficulty,summary,type';
const CHAPTER_FIELDS='id,work_id,chapter_number,chapter_order,ru_title,en_title';
const PARAGRAPH_FIELDS='id,work_id,chapter_id,paragraph_order,original_text,translated_text,key_vocab';
const idString = value => String(value??'');
const isId = value => /^[1-9][0-9]*$/.test(String(value??''));
const same = (a,b) => idString(a)===idString(b);
const workName = w=>w.ru_title?.trim()||w.en_title?.trim()||'Untitled work';
const authorNames=w=>{const ru=w.ru_author?.trim()||'',en=w.en_author?.trim()||'';return [ru,en&&en.toLocaleLowerCase()!==ru.toLocaleLowerCase()?en:''].filter(Boolean).join(' · ');};
const chapterName = c=>{
  const n=c.chapter_number??c.chapter_order;
  const title=c.ru_title?.trim()||c.en_title?.trim()||'';
  return n!=null?'Chapter '+n+(title?' · '+title:''):title||'Chapter';
};
const keyFor = (work,chapter)=>idString(work)+':'+idString(chapter);
const normalize = word=>word.toLocaleLowerCase('ru').normalize('NFC');
// Count only the original text so translations do not inflate reading length.
const countWords=text=>(String(text??'').match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[-‑'’][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)||[]).length;
const formatWordCount=count=>new Intl.NumberFormat('en-US').format(count)+' '+(count===1?'word':'words');
let worksCache=null, chaptersCache=null, catalogTask=null;
async function requestRows(table, filters, signal) {
  const rows=[]; const size=500;
  for(let offset=0;;) {
    const url=new URL(SUPABASE_URL+'/rest/v1/'+table);
    for(const [k,v] of Object.entries({...filters,limit:size,offset})) url.searchParams.set(k,v);
    let response;
    try {
      response=await fetch(url,{headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Accept:'application/json'},signal,cache:'no-store'});
    } catch (e) {
      if(e.name==='AbortError') throw e;
      throw new Error('Could not reach Supabase. Check your internet connection and whether your free project is active.');
    }
    if(!response.ok) throw new Error('Supabase returned HTTP '+response.status+'. Check this table’s read access policies and project status.');
    const data=await response.json();
    if(!Array.isArray(data)) throw new Error('Unexpected data response.');
    rows.push(...data);
    if(data.length<size) return rows;
    offset+=data.length;
  }
}
async function catalog() {
  if(worksCache&&chaptersCache) return {works:worksCache,chapters:chaptersCache};
  if(!catalogTask) catalogTask=Promise.all([
    requestRows('literary_works',{select:WORK_FIELDS,order:'id.asc'}),
    requestRows('literary_chapters',{select:CHAPTER_FIELDS,order:'work_id.asc,chapter_order.asc.nullslast,id.asc'})
  ]).then(([works,chapters])=>{
    worksCache=works;chaptersCache=chapters;return {works,chapters};
  }).finally(()=>{catalogTask=null;});
  return catalogTask;
}
function workChapters(chapters, workId) { return chapters.filter(c=>same(c.work_id,workId)); }
function finishedWork(work,chapters) {
  const own=workChapters(chapters,work.id);
  return own.length>0&&own.every(c=>state.completed[keyFor(work.id,c.id)]);
}
function navReader(workId,chapterId) {
  const params=new URLSearchParams({work_id:idString(workId)});
  if(isId(chapterId)) params.set('chapter_id',idString(chapterId));
  location.hash='reader?'+params;
}
function refreshCatalog() { worksCache=null;chaptersCache=null;return render(); }
function navigate(route){location.hash=route;}
function closeMobileNav(){rail.classList.remove('open');mobileNav.setAttribute('aria-expanded','false');}
mobileNav.addEventListener('click',()=>{let open=rail.classList.toggle('open');mobileNav.setAttribute('aria-expanded',String(open));});
document.querySelector('.navigation').addEventListener('click',closeMobileNav);
function setMobileMenuHidden(hide){
  const hidden=Boolean(hide&&mobileViewport.matches);
  if(shell.classList.contains('mobile-menu-hidden')===hidden)return;
  if(hidden){closeMobileNav();if(mobileHeader.contains(document.activeElement))document.activeElement.blur();}
  shell.classList.toggle('mobile-menu-hidden',hidden);
  mobileHeader.inert=hidden;
  if(hidden)mobileHeader.setAttribute('aria-hidden','true');else mobileHeader.removeAttribute('aria-hidden');
}
function attachLibraryMenu(){
  let lastY=Math.max(0,window.scrollY),travel=0,frame=0;
  const update=()=>{
    frame=0;const y=Math.max(0,window.scrollY),delta=y-lastY;lastY=y;
    if(!mobileViewport.matches||y<=5){travel=0;setMobileMenuHidden(false);return;}
    if(!delta)return;
    travel=(Math.sign(travel)===Math.sign(delta)?travel:0)+delta;
    const hidden=shell.classList.contains('mobile-menu-hidden');
    if(travel>=24&&!hidden){setMobileMenuHidden(true);travel=0;}
    else if(travel<=-12&&hidden){setMobileMenuHidden(false);travel=0;}
  };
  const scroll=()=>{if(!frame)frame=requestAnimationFrame(update);};
  const resize=()=>{lastY=Math.max(0,window.scrollY);travel=0;if(!mobileViewport.matches||lastY<=5)setMobileMenuHidden(false);};
  window.addEventListener('scroll',scroll,{passive:true});mobileViewport.addEventListener('change',resize);
  return ()=>{window.removeEventListener('scroll',scroll);mobileViewport.removeEventListener('change',resize);if(frame)cancelAnimationFrame(frame);};
}

let renderCount=0, controller=null, readerCleanup=null, libraryCleanup=null;
async function render() {
  const mine=++renderCount;
  if(readerCleanup){readerCleanup();readerCleanup=null;}
  if(libraryCleanup){libraryCleanup();libraryCleanup=null;}
  setMobileMenuHidden(false);
  if(controller)controller.abort();
  controller=new AbortController();
  const signal=controller.signal;
  const [route,query='']=location.hash.slice(1).split('?');
  const current=['library','reader','vocabulary','profile','studio'].includes(route)?route:'library';
  if(current!=='reader')shell.classList.remove('sidebar-hidden');
  document.querySelectorAll('[data-route]').forEach(a=>{
    const active=a.dataset.route===(current==='reader'?'library':current);
    a.classList.toggle('active',active);
    if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  document.title=(current==='reader'?'Reader':current==='studio'?'Library studio':current[0].toUpperCase()+current.slice(1))+' · Lectora';
  closeMobileNav();
  if(current==='vocabulary'){showVocabulary();return;}
  if(current==='profile'){showProfile();return;}
  loading(current==='reader'?'Opening the chapter…':'Loading your library…');
  try {
    const {works,chapters}=await catalog();
    if(mine!==renderCount)return;
    if(current==='reader') await showReader(new URLSearchParams(query),works,chapters,mine,signal);
    else if(current==='studio') showStudio(works,chapters,mine,signal);
    else {showLibrary(works,chapters);libraryCleanup=attachLibraryMenu();}
  } catch(e) { if(mine===renderCount&&e.name!=='AbortError')errorView(e.message); }
}
function stat(glyph,label,value) {
  return el('div',{class:'stat'},el('span',{class:'glyph','aria-hidden':'true'},glyph),el('span',{class:'label'},label),el('strong',{},String(value)));
}
function selectFilter(label,values) {
  const select=el('select',{'aria-label':label},el('option',{value:''},label));
  values.forEach(v=>select.append(el('option',{value:v},v)));
  return select;
}
const uniqueValues=(rows,key)=>[...new Set(rows.map(r=>r[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
function showLibrary(works,chapters) {
  const readerLink=(w,c,label,aria='Read '+workName(w))=>el('a',{class:'primary',href:'#reader?'+new URLSearchParams({work_id:idString(w.id),...(c?{chapter_id:idString(c.id)}:{})}),'aria-label':aria},label);
  const titleBlock=w=>el('div',{class:'book-title-block'},el('h3',{class:'book-title',lang:'ru'},workName(w)),
    w.en_title?el('p',{class:'book-subtitle'},w.en_title):null,authorNames(w)?el('p',{class:'book-author'},authorNames(w)):null);
  const search=el('input',{type:'search',placeholder:'Search titles, authors and summaries','aria-label':'Search books'});
  const level=selectFilter('All levels',uniqueValues(works,'difficulty'));
  const genre=selectFilter('All genres',uniqueValues(works,'type'));
  const grid=el('div',{class:'book-grid'});
  const count=el('span',{class:'muted','aria-live':'polite'});
  const viewButtons=[];
  const setView=view=>{
    state.settings.libraryView=view;persist();
    grid.classList.toggle('book-list',view==='list');
    for(const control of viewButtons)control.setAttribute('aria-pressed',String(control.dataset.view===view));
  };
  for(const [view,label] of [['cards','Cards'],['list','List']]){
    viewButtons.push(btn(label,()=>setView(view),'secondary view-option',{'data-view':view,'aria-label':label+' view','aria-pressed':'false'}));
  }
  setView(state.settings.libraryView==='list'?'list':'cards');
  const continuation=el('section',{class:'continue-section','aria-label':'Continue reading'});
  function renderContinuation(){
    const current=works.filter(w=>isId(state.recent[idString(w.id)])&&!state.hiddenRecent[idString(w.id)]&&!finishedWork(w,chapters))
      .map(w=>({w,chapter:workChapters(chapters,w.id).find(c=>same(c.id,state.recent[idString(w.id)]))}))
      .filter(x=>x.chapter).sort((a,b)=>(state.recentAt[idString(b.w.id)]||0)-(state.recentAt[idString(a.w.id)]||0)).slice(0,3);
    continuation.replaceChildren(el('div',{class:'section-title'},el('h2',{tabindex:'-1'},'Continue reading'),el('span',{class:'eyebrow'},'YOUR READING TABLE')));
    if(current.length){
      const shelf=el('div',{class:'continue-grid'});
      for(const {w,chapter} of current){
        const owned=workChapters(chapters,w.id);
        const idx=owned.findIndex(c=>same(c.id,chapter.id));
        const remove=btn('Remove',()=>{
          state.hiddenRecent[idString(w.id)]=true;
          persist();renderContinuation();
          continuation.querySelector('h2')?.focus({preventScroll:true});
          if(storageOK)flash('Removed from Continue reading. Your progress is kept.');
        },'remove-recent',{'aria-label':'Remove '+workName(w)+' from Continue reading','title':'Hide from Continue reading; keep reading progress'});
        shelf.append(el('article',{class:'continue-card'},
          el('div',{class:'continue-content'},el('p',{class:'eyebrow'},'CHAPTER '+(idx+1)+' OF '+owned.length),titleBlock(w),el('p',{class:'resume-detail'},chapterName(chapter))),
          el('div',{class:'continue-actions'},readerLink(w,chapter,'Continue reading →','Continue reading '+workName(w)),remove)));
      }
      continuation.append(shelf);
    } else continuation.append(el('p',{class:'continue-empty muted'},'Open a text from the collection. Your next reading session will begin here.'));
  }
  renderContinuation();
  function filter() {
    const term=search.value.trim().toLocaleLowerCase();
    const found=works.filter(w=>
      (!term||[w.ru_title,w.en_title,w.ru_author,w.en_author,w.summary].some(v=>v?.toLocaleLowerCase().includes(term)))&&
      (!level.value||w.difficulty===level.value)&&(!genre.value||w.type===genre.value)
    );
    grid.replaceChildren();
    count.textContent=found.length+' '+(found.length===1?'text':'texts');
    if(!found.length) {grid.append(el('div',{class:'empty'},'No texts match these filters.'));return;}
    for(const w of found) {
      const owned=workChapters(chapters,w.id);
      const last=state.recent[idString(w.id)];
      const target=owned.find(c=>same(c.id,last))||owned[0];
      grid.append(el('article',{class:'card book-card'},
        el('div',{class:'book-details'},el('div',{class:'badges'},badge(w.difficulty),badge(w.type),finishedWork(w,chapters)?badge('Completed'):null),
        titleBlock(w),w.summary?el('p',{class:'summary'},w.summary):null),
        el('div',{class:'card-footer'},el('small',{},owned.length+' '+(owned.length===1?'chapter':'chapters')),readerLink(w,target,last?'Continue':'Read'))));
    }
  }
  search.addEventListener('input',filter);level.addEventListener('change',filter);genre.addEventListener('change',filter);
  main.replaceChildren(el('div',{class:'library-page'},
    el('p',{class:'eyebrow library-kicker'},'THE LECTORA READING ROOM'),
    heading('Library','Curated Russian texts with English translations. Take your time with a good book.'),
    el('section',{class:'stats','aria-label':'Reading statistics'},stat('▥','Texts in library',works.length),stat('▤','Words saved',state.words.length),stat('✓','Texts completed',works.filter(w=>finishedWork(w,chapters)).length)),
    continuation,
    el('div',{class:'section-title collection-heading'},el('h2',{},'Explore the library'),el('div',{class:'view-switch','aria-label':'Library view'},viewButtons)),
    el('div',{class:'filters'},search,level,genre),grid,el('div',{class:'card-footer library-footer'},count,btn('Refresh library',refreshCatalog,'secondary'))));
  filter();
}
function createWordText(text,context) {
  const fragment=document.createDocumentFragment();
  const chunks=String(text||'').split(/([\p{Script=Cyrillic}]+(?:[-‑][\p{Script=Cyrillic}]+)*)/gu);
  for(const part of chunks) {
    if(!part)continue;
    if(/^[\p{Script=Cyrillic}]/u.test(part)) {
      const key=normalize(part); const saved=state.words.some(w=>w.key===key);
      fragment.append(el('button',{class:'word'+(saved?' saved':''),type:'button',onclick:()=>openWord(part,context),'aria-label':'Save Russian word '+part},part));
    } else fragment.append(document.createTextNode(part));
  }
  return fragment;
}
let pendingWord=null;
// The compact, attributed OpenRussian index is served as static JSON from
// GitHub Pages. Only one small shard is fetched when a reader taps a word.
// No Supabase dictionary storage or external translation service is required.
const dictionaryCache=new Map();
const normalizeLookup=word=>String(word??'').toLocaleLowerCase('ru').replace(/['’\u0301]/g,'').replace(/‑/g,'-').normalize('NFC').trim();
async function loadDictionaryShard(key){
  const bucket=String(key.charCodeAt(0)%16).padStart(2,'0');
  if(dictionaryCache.has(bucket)){
    const existing=dictionaryCache.get(bucket);
    dictionaryCache.delete(bucket);dictionaryCache.set(bucket,existing);
    return existing;
  }
  const task=fetch(new URL('./dictionary-'+bucket+'.json?v=1',import.meta.url))
    .then(r=>{if(!r.ok)throw new Error('Dictionary file unavailable');return r.json();})
    .then(data=>{if(!data||!Array.isArray(data.e)||!data.f)throw new Error('Invalid dictionary file');return data;})
    .catch(error=>{dictionaryCache.delete(bucket);throw error;});
  dictionaryCache.set(bucket,task);
  while(dictionaryCache.size>4)dictionaryCache.delete(dictionaryCache.keys().next().value);
  return task;
}
async function lookupDictionary(word){
  const key=normalizeLookup(word);
  if(!/^[а-яё]+(?:-[а-яё]+)*$/u.test(key))return [];
  const find=async term=>{
    const data=await loadDictionaryShard(term);
    if(!Object.hasOwn(data.f,term))return [];
    const ids=Array.isArray(data.f[term])?data.f[term]:[data.f[term]];
    return ids.map(i=>data.e[i]).filter(Boolean).map(([lemma,pos,gloss])=>({lemma,pos,gloss}));
  };
  let result=await find(key);
  if(!result.length&&key.includes('ё'))result=await find(key.replace(/ё/g,'е'));
  const unique=new Map();
  for(const entry of result)unique.set(entry.lemma+'\u0000'+entry.pos+'\u0000'+entry.gloss,entry);
  return [...unique.values()].sort((a,b)=>Number(b.lemma===key)-Number(a.lemma===key));
}
const dictionaryResults=document.querySelector('#dictionary-results');
const saveWordButton=document.querySelector('#word-save');
function openWord(word,context){
  const key=normalize(word);const existing=state.words.find(w=>w.key===key);
  const request={word,key,context,existing,matches:[],loading:true};
  pendingWord=request;
  document.querySelector('#word-heading').textContent=word;
  document.querySelector('#word-context').textContent=context?.title?'From '+context.title+(context.chapter?' · '+context.chapter:''):'Your vocabulary';
  dictionaryResults.replaceChildren(el('p',{class:'muted lookup-state',role:'status'},'Looking up this word…'));
  dictionaryResults.setAttribute('aria-busy','true');saveWordButton.disabled=true;
  saveWordButton.textContent=existing?'Save word':'Save word';
  modal.returnValue='cancel';
  if(!modal.open)modal.showModal();
  document.querySelector('#word-cancel').focus();
  lookupDictionary(word).then(matches=>{
    if(pendingWord!==request||!modal.open)return;
    request.matches=matches;request.loading=false;
    dictionaryResults.setAttribute('aria-busy','false');saveWordButton.disabled=false;
    dictionaryResults.replaceChildren();
    if(!matches.length){
      dictionaryResults.append(el('div',{class:'lookup-state'},el('p',{},'No dictionary entry found.'),el('p',{class:'muted'},'You can still save this word for later.')));
      return;
    }
    for(const entry of matches){
      dictionaryResults.append(el('article',{class:'dictionary-entry'},
        el('div',{class:'entry-heading'},el('strong',{lang:'ru'},entry.lemma),entry.pos!=='other'?el('span',{class:'entry-pos'},entry.pos):null),
        el('p',{class:'entry-gloss',lang:'en'},entry.gloss)));
    }
  }).catch(()=>{
    if(pendingWord!==request||!modal.open)return;
    request.loading=false;dictionaryResults.setAttribute('aria-busy','false');saveWordButton.disabled=false;
    dictionaryResults.replaceChildren(el('div',{class:'lookup-state'},el('p',{},'Dictionary could not load.'),el('p',{class:'muted'},'Try tapping the word again, or save it without a translation.')));
  });
}
wordForm.addEventListener('submit',event=>{
  if(event.submitter?.value!=='save'||!pendingWord)return;
  if(pendingWord.loading){event.preventDefault();return;}
  const {word,key,context,existing,matches}=pendingWord;
  const meaning=matches.length===1?matches[0].gloss:matches.map(m=>m.lemma+' — '+m.gloss).join('\n');
  if(existing){if(meaning)existing.meaning=meaning;}
  else state.words.push({word,key,meaning,context,added:new Date().toISOString()});
  persist();flash('Word saved on this device');
  document.querySelectorAll('.word').forEach(button=>{if(normalize(button.textContent)===key)button.classList.add('saved');});
});
modal.addEventListener('close',()=>{pendingWord=null;});
modal.addEventListener('click',event=>{if(event.target===modal)modal.close();});

async function showReader(params,works,chapters,mine,signal) {
  const workId=params.get('work_id'),requested=params.get('chapter_id');
  const work=isId(workId)?works.find(w=>same(w.id,workId)):null;
  if(!work){main.replaceChildren(heading('Text not found','Choose a book from the library.'),btn('Back to library',()=>navigate('library'),'primary'));return;}
  const own=workChapters(chapters,work.id);
  if(!own.length){main.replaceChildren(heading(workName(work),'No chapters have been added to this work yet.'),btn('Back to library',()=>navigate('library')));return;}
  const selected=requested?own.find(c=>same(c.id,requested)):own.find(c=>same(c.id,state.recent[idString(work.id)]))||own[0];
  if(!selected){main.replaceChildren(heading(workName(work),'This chapter does not belong to the selected work.'),btn('Open first chapter',()=>navReader(work.id,own[0].id),'primary'),btn('Back to library',()=>navigate('library')));return;}
  const index=own.findIndex(c=>same(c.id,selected.id));
  const rows=await requestRows('literary_paragraphs',{select:PARAGRAPH_FIELDS,work_id:'eq.'+work.id,chapter_id:'eq.'+selected.id,order:'paragraph_order.asc.nullslast,id.asc'},signal);
  if(renderCount!==mine)return;
  const wordCount=rows.reduce((total,row)=>total+countWords(row.original_text),0);
  document.title=(work.en_title||workName(work))+' · Lectora';
  const ck=keyFor(work.id,selected.id);
  state.recent[idString(work.id)]=idString(selected.id);state.recentAt[idString(work.id)]=Date.now();delete state.hiddenRecent[idString(work.id)];persist();
  if(!requested)history.replaceState(null,'','#reader?'+new URLSearchParams({work_id:idString(work.id),chapter_id:idString(selected.id)}));
  const chapterSelect=el('select',{id:'chapters','aria-label':'Chapter'});
  own.forEach(c=>chapterSelect.append(el('option',{value:idString(c.id)},chapterName(c))));
  chapterSelect.value=idString(selected.id);
  chapterSelect.addEventListener('change',()=>navReader(work.id,chapterSelect.value));
  const modeSelect=el('select',{id:'mode','aria-label':'Reading mode'});
  Object.entries(modes).forEach(([value,label])=>modeSelect.append(el('option',{value},label)));
  modeSelect.value=state.settings.mode;
  const paper=el('section',{class:'reader-paper mode-'+state.settings.mode,'aria-label':'Chapter text'});
  const revealLabel=expanded=>(expanded?'Hide':'Show')+(state.settings.mode==='study'?' translation and notes':' translation');
  modeSelect.addEventListener('change',()=>{
    state.settings.mode=modeSelect.value;persist();paper.className='reader-paper mode-'+state.settings.mode;
    // Switching reading modes starts each reveal paragraph closed again.
    for(const row of paper.querySelectorAll('.paragraph-row')){
      row.querySelector('.translation').classList.remove('revealed');
      const control=row.querySelector('.reveal-button');
      control.textContent=revealLabel(false);control.setAttribute('aria-expanded','false');
      const translated=row.querySelector('.translation'),notes=row.querySelector('.study-notes');
      control.setAttribute('aria-controls',translated.id+(state.settings.mode==='study'&&notes?' '+notes.id:''));
    }
  });
  const textControls=el('div',{class:'button-pair'},btn('A−',()=>changeSize(-1),'secondary',{'aria-label':'Decrease text size'}),btn('A+',()=>changeSize(1),'secondary',{'aria-label':'Increase text size'}));
  const themeButton=btn(state.settings.theme==='dark'?'☀ Light background':'☾ Dark background',()=>{
    state.settings.theme=state.settings.theme==='dark'?'light':'dark';applySettings();persist();themeButton.textContent=state.settings.theme==='dark'?'☀ Light background':'☾ Dark background';
  });
  const control=(label,content,id)=>el('div',{class:'control'},id?el('label',{for:id},label):el('span',{class:'label'},label),content);
  const chapterComplete=btn(state.completed[ck]?'✓ Completed':'✓ Mark as completed',()=>{
    if(state.completed[ck])delete state.completed[ck];else state.completed[ck]=true;
    persist();chapterComplete.textContent=state.completed[ck]?'✓ Completed':'✓ Mark as completed';chapterComplete.setAttribute('aria-pressed',String(!!state.completed[ck]));
    flash(state.completed[ck]?'Chapter marked as completed':'Chapter marked as unread');
  },'primary complete',{'aria-pressed':String(!!state.completed[ck])});
  const previous=()=>navReader(work.id,own[index-1].id);
  const next=()=>navReader(work.id,own[index+1].id);
  const prevBtn=()=>btn('‹ Previous',previous,'secondary',{disabled:index===0,'aria-label':'Previous chapter'});
  const nextBtn=()=>btn('Next ›',next,'secondary',{disabled:index===own.length-1,'aria-label':'Next chapter'});
  const tools=el('div',{class:'tools panel reader-toolbar',role:'region','aria-label':'Reading controls'},
    control('Chapter',chapterSelect,'chapters'),control('Reading mode',modeSelect,'mode'),control('Text size',textControls),control('Background',themeButton));
  const progress=el('div',{class:'reading-progress',role:'progressbar','aria-label':'Chapter reading progress','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':'0'},el('div',{class:'reading-progress-fill'}));
  const title=el('div',{class:'reader-heading'},el('div',{class:'badges'},badge(work.difficulty),badge(work.type)),el('h1',{lang:'ru'},workName(work)),work.en_title?el('p',{class:'book-subtitle',lang:'en'},work.en_title):null,authorNames(work)?el('p',{class:'byline'},authorNames(work)):null);
  const ords=new Map();
  for(const r of rows) if(r.paragraph_order!=null)ords.set(r.paragraph_order,(ords.get(r.paragraph_order)||0)+1);
  const duplicateCount=[...ords.values()].filter(n=>n>1).length;
  const nullCount=rows.filter(r=>r.paragraph_order==null).length;
  const warning=duplicateCount||nullCount?notice('Source data warning: '+(duplicateCount?duplicateCount+' repeated paragraph positions. ':'')+(nullCount?nullCount+' paragraphs have no position. ':'')+'All records are shown; ties are ordered by record ID.','warning'):null;
  paper.append(el('p',{class:'reader-instruction'},'Tap a Russian word for its English dictionary meaning and save it to your vocabulary.'),
    el('div',{class:'parallel-head'},el('span',{},'Russian'),el('span',{},'English')));
  if(!rows.length)paper.append(el('p',{class:'empty'},'No paragraph records are linked to this chapter yet.'));
  for(const r of rows) {
    const context={title:workName(work),chapter:chapterName(selected),workId:idString(work.id),chapterId:idString(selected.id)};
    const rus=el('div',{class:'paragraph-text original',lang:'ru'},createWordText(r.original_text,context));
    const eng=el('div',{class:'paragraph-text translation',lang:'en',id:'translation-'+r.id},r.translated_text||'');
    const keyVocab=String(r.key_vocab??'').trim();
    const studyNotes=keyVocab?el('section',{class:'study-notes',id:'study-notes-'+r.id,'aria-label':'Vocabulary and notes'},
      el('h3',{class:'study-notes-heading'},'Vocabulary & notes'),
      el('div',{class:'study-notes-text'},keyVocab)):null;
    const reveal=btn(revealLabel(false),()=>{
      eng.classList.toggle('revealed');const is=eng.classList.contains('revealed');reveal.textContent=revealLabel(is);reveal.setAttribute('aria-expanded',String(is));
    },'secondary reveal-button',{'aria-expanded':'false','aria-controls':eng.id+(state.settings.mode==='study'&&studyNotes?' '+studyNotes.id:'')});
    const row=el('div',{class:'paragraph-row','data-paragraph-id':idString(r.id),'data-paragraph-order':idString(r.paragraph_order)},rus,eng,studyNotes,reveal);
    paper.append(row);
  }
  const noteText=el('textarea',{placeholder:'Write your notes about this text…','aria-label':'Notes for this chapter'});
  noteText.value=state.notes[ck]||'';
  const saveNotes=()=>{state.notes[ck]=noteText.value;persist();flash('Notes saved on this device');};
  // Drafts are stored locally as you type to prevent accidental loss.
  noteText.addEventListener('input',()=>{state.notes[ck]=noteText.value;persist();});
  const notes=el('section',{class:'panel notes'},el('h2',{},'My notes'),el('p',{class:'muted'},'Private to this browser. Not synced across devices yet.'),noteText,btn('Save notes',saveNotes,'primary'));
  const toggleMenu=btn(shell.classList.contains('sidebar-hidden')?'Show menu':'Hide menu',()=>{
    const hidden=shell.classList.toggle('sidebar-hidden');toggleMenu.textContent=hidden?'Show menu':'Hide menu';toggleMenu.setAttribute('aria-expanded',String(!hidden));
  },'secondary desktop-only',{'aria-controls':'rail','aria-expanded':String(!shell.classList.contains('sidebar-hidden'))});
  const reader=el('div',{class:'reader'},
    el('div',{class:'reader-top'},toggleMenu,el('a',{href:'#library',class:'back'},'← Back to library'),btn('Refresh chapter',()=>render(),'secondary')),
    title,tools,el('p',{class:'chapter-caption',title:'Word count of the Russian original'},chapterName(selected)+' · '+formatWordCount(wordCount)),
    warning,paper,el('div',{class:'reading-end'},el('p',{class:'eyebrow'},'END OF CHAPTER'),chapterComplete),
    el('div',{class:'bottom-nav'},prevBtn(),nextBtn()),notes,progress);
  main.replaceChildren(reader);
  window.scrollTo({top:0,behavior:'instant'});
  readerCleanup=attachReaderToolbar(reader,tools,paper,progress,rows.length>0);
}
function attachReaderToolbar(reader,toolbar,paper,progress,hasText){
  let lastY=window.scrollY,travel=0,frame=0,hidden=false;
  const show=()=>{hidden=false;travel=0;toolbar.classList.remove('toolbar-hidden');};
  const hide=()=>{hidden=true;travel=0;toolbar.classList.add('toolbar-hidden');setMobileMenuHidden(true);};
  const updateProgress=()=>{
    if(!hasText){progress.setAttribute('aria-valuenow','0');progress.firstElementChild.style.width='0%';return;}
    const r=paper.getBoundingClientRect();
    const viewport=Math.max(1,window.innerHeight);
    const visible=Math.min(r.height,Math.max(0,viewport-r.top));
    const value=Math.round(Math.max(0,Math.min(1,visible/Math.max(1,r.height)))*100);
    progress.setAttribute('aria-valuenow',String(value));
    progress.firstElementChild.style.width=value+'%';
  };
  const update=()=>{
    frame=0;const y=Math.max(0,window.scrollY),delta=y-lastY;lastY=y;
    // The mobile menu remains hidden on upward scrolling and taps until the page top.
    if(y<=5||!mobileViewport.matches)setMobileMenuHidden(false);
    const stickyTop=parseFloat(getComputedStyle(toolbar).top)||0;
    const atTop=y<30||(!hidden&&toolbar.getBoundingClientRect().top>stickyTop+4);
    if(atTop)show();
    else if(delta){
      travel=(Math.sign(travel)===Math.sign(delta)?travel:0)+delta;
      if(travel>=24&&!hidden)hide();
      else if(travel<=-14&&hidden)show();
    }
    updateProgress();
  };
  const onScroll=()=>{if(!frame)frame=requestAnimationFrame(update);};
  const onTap=()=>{if(hidden)show();};
  const onFocus=()=>{if(hidden)show();};
  const onResize=()=>{if(!mobileViewport.matches||window.scrollY<=5)setMobileMenuHidden(false);show();updateProgress();};
  window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',onResize,{passive:true});
  reader.addEventListener('click',onTap);toolbar.addEventListener('focusin',onFocus);
  const resizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(updateProgress):null;
  resizeObserver?.observe(paper);updateProgress();
  return ()=>{window.removeEventListener('scroll',onScroll);window.removeEventListener('resize',onResize);reader.removeEventListener('click',onTap);toolbar.removeEventListener('focusin',onFocus);resizeObserver?.disconnect();if(frame)cancelAnimationFrame(frame);};
}
function changeSize(delta) {state.settings.size=Math.min(32,Math.max(14,state.settings.size+delta));applySettings();persist();}
function showVocabulary() {
  const list=el('ul',{class:'item-list'});const search=el('input',{type:'search',placeholder:'Search your words','aria-label':'Search vocabulary'});
  function draw(){
    const term=search.value.trim().toLocaleLowerCase();
    const rows=[...state.words].reverse().filter(w=>!term||[w.word,w.meaning].some(v=>v?.toLocaleLowerCase().includes(term)));
    list.replaceChildren();
    if(!rows.length){list.append(el('li',{class:'muted'},'No saved words match. Tap a Russian word in the reader to add it.'));return;}
    for(const w of rows){
      const meaning=el('p',{class:'muted saved-meaning'},w.meaning||'No dictionary meaning saved');
      const edit=btn('View',()=>{openWord(w.word,w.context);modal.addEventListener('close',draw,{once:true});});
      const remove=btn('Remove',()=>{state.words=state.words.filter(v=>v.key!==w.key);persist();draw();flash('Word removed');});
      list.append(el('li',{},el('div',{},el('strong',{lang:'ru'},w.word),meaning,el('p',{class:'muted'},w.context?.title||'')),el('div',{class:'button-pair'},edit,remove)));
    }
  }
  search.addEventListener('input',draw);
  main.replaceChildren(heading('Vocabulary','Your personal list of Russian words.'),notice('Saved in this browser. English meanings are from OpenRussian; account sync is not connected yet.'),el('section',{class:'panel'},search,list));draw();
}
function showProfile(){
  const theme=el('select',{'aria-label':'Background'},el('option',{value:'light'},'Light'),el('option',{value:'dark'},'Dark'));theme.value=state.settings.theme;
  theme.addEventListener('change',()=>{state.settings.theme=theme.value;applySettings();persist();});
  const mode=el('select',{'aria-label':'Reading mode'},Object.entries(modes).map(([v,l])=>el('option',{value:v},l)));mode.value=state.settings.mode;
  mode.addEventListener('change',()=>{state.settings.mode=mode.value;persist();});
  main.replaceChildren(heading('Profile','Your reading preferences'),notice('This version uses local browser storage, not a user account. Your notes, words and progress are not synced.'),
    el('section',{class:'panel'},el('h2',{},'Reading preferences'),el('div',{class:'filters'},theme,mode,el('div',{class:'button-pair'},btn('A−',()=>changeSize(-1)),btn('A+',()=>changeSize(1))))),
    el('section',{class:'stats'},stat('▤','Words saved',state.words.length),stat('✓','Chapters completed',Object.keys(state.completed).length),stat('✎','Chapters with notes',Object.values(state.notes).filter(Boolean).length)));
}
async function showStudio(works,chapters,mine,signal){
  const panel=el('section',{class:'panel'},el('h2',{},'Current catalog'),el('p',{class:'muted',role:'status'},'Checking chapter records…'));
  main.replaceChildren(heading('Library studio','Read-only catalog overview'),notice('Manage or edit literary content in your existing Supabase Table Editor. This first version never writes to the database.'),panel);
  try{
    const rows=await requestRows('literary_paragraphs',{select:'id,work_id,chapter_id,paragraph_order',order:'id.asc'},signal);
    if(mine!==renderCount)return;
    const list=el('ul',{class:'item-list'});
    for(const work of works) {
      const own=workChapters(chapters,work.id);
      const total=rows.filter(r=>same(r.work_id,work.id));
      for(const chapter of own){
        const matching=total.filter(r=>same(r.chapter_id,chapter.id));
        const count=new Map();for(const r of matching)if(r.paragraph_order!=null)count.set(r.paragraph_order,(count.get(r.paragraph_order)||0)+1);
        const duplicates=[...count.values()].filter(n=>n>1).length;
        list.append(el('li',{},el('div',{},el('strong',{},workName(work)+' · '+chapterName(chapter)),el('p',{class:'muted'},matching.length+' paragraphs'+(duplicates?' · '+duplicates+' repeated positions':''))),el('a',{class:'secondary',href:'#reader?'+new URLSearchParams({work_id:idString(work.id),chapter_id:idString(chapter.id)})},'Preview')));
      }
      if(!own.length)list.append(el('li',{},workName(work)+' · No chapters'));
      const unmapped=total.filter(r=>!own.some(c=>same(c.id,r.chapter_id))).length;
      if(unmapped)list.append(el('li',{class:'muted'},unmapped+' paragraph records do not match a chapter in '+workName(work)));
    }
    panel.replaceChildren(el('h2',{},'Current catalog'),list,btn('Refresh data',refreshCatalog));
  }catch(e){if(mine===renderCount&&e.name!=='AbortError')panel.append(notice(e.message,'error'));}
}
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);});
if(!location.hash)history.replaceState(null,'','#library');
render();
