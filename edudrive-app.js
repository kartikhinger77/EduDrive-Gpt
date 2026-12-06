const ADMIN_EMAIL = 'coder.hacker.12.8@gmail.com';
const DB_NAME = 'edudrive-local-v2';
const resources = [];
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
let chosenGrade=0, query='', chosenSubject='all', listening=false, recognizer=null;
let db=null, adminIsSignedIn=false, previewUrl=null, toastTimer;
let faceLandmarker=null, eyeStream=null, eyeRaf=0, eyeRaw=null, eyeHistory=[], eyeMap=null;
let handLandmarker=null, handStream=null, handRaf=0, handLastVideoTime=-1, handLastInfer=0, handLastDetected=0, handPinching=false, handClickCooldown=0;
let handSmooth={x:innerWidth/2,y:innerHeight/2};
let eyeSmooth={x:innerWidth/2,y:innerHeight/2}, eyeLastVideoTime=-1, eyeLastInfer=0;
let calibrationSamples=[], calibrationIndex=0, calibrationActive=false;
let dwellTarget=null, dwellStart=0, lastClickedTarget=null, dwellCooldown=0;

function dbOpen(){
  if(db)return Promise.resolve(db);
  if(!('indexedDB' in window))return Promise.reject(new Error('This browser does not support local storage for PDFs.'));
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB_NAME,1);
    req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('uploads'))d.createObjectStore('uploads',{keyPath:'id'});if(!d.objectStoreNames.contains('settings'))d.createObjectStore('settings',{keyPath:'id'});};
    req.onsuccess=()=>{db=req.result;db.onversionchange=()=>db.close();resolve(db);};
    req.onerror=()=>reject(req.error||new Error('Could not open browser storage.'));
  });
}
async function dbRequest(store,mode,action){
  const d=await dbOpen();
  return new Promise((resolve,reject)=>{
    const tx=d.transaction(store,mode), req=action(tx.objectStore(store));
    let value;
    req.onsuccess=()=>{value=req.result;};
    req.onerror=()=>reject(req.error||new Error('Browser storage request failed.'));
    tx.oncomplete=()=>resolve(value);
    tx.onerror=()=>reject(tx.error||new Error('Could not save in browser storage.'));
    tx.onabort=()=>reject(tx.error||new Error('The browser cancelled the save.'));
  });
}
function iconBook(){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16M8 7h8M8 11h7"/></svg>';}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function initials(s){return s.split(/\s+/).map(w=>w[0]).join('').replace(/[^A-Z]/gi,'').slice(0,2).toUpperCase();}
function showToast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3300);}
function openModal(id){$('#'+id).classList.add('open');}
function closeModals(){$$('.modal-backdrop').forEach(m=>m.classList.remove('open'));}

async function init(){
  $$('.grade-list').forEach(group=>group.dataset.range.split(',').forEach(n=>{const b=document.createElement('button');b.className='grade';b.textContent=String(n).padStart(2,'0');b.dataset.grade=n;b.setAttribute('aria-label','Grade '+n);b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>selectGrade(Number(n)));group.appendChild(b);}));
  const gradeOptions=Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'">Grade '+(i+1)+'</option>').join('');
  $('#resourceGrade').innerHTML='<option value="">Choose a grade</option>'+gradeOptions;
  $('#adminGradeFilter').innerHTML='<option value="all">All grades</option>'+gradeOptions;
  $('#adminGradeFilter').addEventListener('change',renderAdminRows);
  $('#search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();render();});
  $('#searchForm').addEventListener('submit',e=>{e.preventDefault();$('#library').scrollIntoView({behavior:'smooth'});});
  $('#subject').addEventListener('change',e=>{chosenSubject=e.target.value;render();});
  $('#themeBtn').addEventListener('click',()=>{document.body.classList.toggle('dark');$('#themeBtn').setAttribute('aria-label',document.body.classList.contains('dark')?'Switch to light theme':'Switch to dark theme');});
  const openUpload=()=>openModal('teacherModal');
  $('#uploadBtn').addEventListener('click',openUpload);
  $('#heroUploadBtn').addEventListener('click',openUpload);
  $('#publishBtn').addEventListener('click',openUpload);
  $('#emptyUploadBtn').addEventListener('click',openUpload);
  $('#teacherForm').addEventListener('submit',addResource);
  $('#resourceFile').addEventListener('change',showSelectedFile);
  $('#browseFiles').addEventListener('click',()=>$('#resourceFile').click());
  const uploadZone=$('#uploadZone');
  ['dragenter','dragover'].forEach(type=>uploadZone.addEventListener(type,e=>{e.preventDefault();uploadZone.classList.add('dragover');}));
  ['dragleave','drop'].forEach(type=>uploadZone.addEventListener(type,e=>{e.preventDefault();uploadZone.classList.remove('dragover');}));
  uploadZone.addEventListener('drop',e=>{const file=e.dataTransfer?.files?.[0];if(!file)return;const transfer=new DataTransfer();transfer.items.add(file);$('#resourceFile').files=transfer.files;showSelectedFile();});
  $('#voiceBtn').addEventListener('click',toggleVoice);
  $('#eyeBtn').addEventListener('click',()=>openModal('eyeModal'));
  $('#enableEye').addEventListener('click',startEye);
  $('#stopEye').addEventListener('click',stopEye);
  $('#stopEyeHud').addEventListener('click',stopEye);
  $('#calibrateEye').addEventListener('click',beginCalibration);
  $('#handBtn').addEventListener('click',()=>openModal('handModal'));
  $('#enableHand').addEventListener('click',startHand);
  $('#stopHand').addEventListener('click',stopHand);
  $('#stopHandHud').addEventListener('click',stopHand);
  $('#calibrationDot').addEventListener('click',recordCalibrationPoint);
  $('#adminBtn').addEventListener('click',openAdmin);
  $('#adminNav').addEventListener('click',e=>{e.preventDefault();openAdmin();});
  $('#adminSetupForm').addEventListener('submit',createAdmin);
  $('#adminLoginForm').addEventListener('submit',loginAdmin);
  $('#adminLogout').addEventListener('click',()=>{adminIsSignedIn=false;$('#adminDashboard').hidden=true;$('#adminLogin').hidden=false;$('#adminLoginPassword').value='';});
  $$('[data-close]').forEach(b=>b.addEventListener('click',closeModals));
  $$('.modal-backdrop').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModals();}));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModals();if(calibrationActive)endCalibration();}});
  try{await dbOpen();const saved=await dbRequest('uploads','readonly',s=>s.getAll());resources.push(...saved.filter(r=>r.file));}
  catch(e){showToast('Local storage is unavailable. Open this page in a current browser and try again.');}
  renderSubjects();render();updateStorageHelp();
}
function selectGrade(n,toggle=true){chosenGrade=toggle&&chosenGrade===n?0:n;$$('.grade').forEach(b=>{const on=chosenGrade!==0&&Number(b.dataset.grade)===chosenGrade;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});render();}
function renderSubjects(){const options=Array.from(new Set(resources.map(r=>r.subject))).sort();$('#subject').innerHTML='<option value="all">All subjects</option>'+options.map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join('');if(options.includes(chosenSubject))$('#subject').value=chosenSubject;else{chosenSubject='all';$('#subject').value='all';}}
function render(){
  const filtered=resources.filter(r=>(!chosenGrade||r.grade===chosenGrade)&&(chosenSubject==='all'||r.subject===chosenSubject)&&(!query||[r.title,r.subject,r.topic,r.teacher,r.desc].join(' ').toLowerCase().includes(query)));
  $('#resultCount').textContent=filtered.length+' '+(filtered.length===1?'resource':'resources')+(chosenGrade?' · Grade '+chosenGrade:'');
  $('#empty').classList.toggle('show',!filtered.length);
  $('#cards').innerHTML=filtered.map(r=>'<article class="card"><div class="card-top"><div class="cover '+esc(r.kind||'blue')+'" aria-hidden="true">'+iconBook()+'</div><div class="card-info"><span class="tag">'+esc(r.subject)+'</span><h3>'+esc(r.title)+'</h3><div class="metadata">Grade <b>'+r.grade+'</b><i>·</i>'+esc(r.topic)+'</div><div class="metadata">Saved on this device</div></div></div><div class="teacher"><span class="avatar">'+esc(initials(r.teacher||'You'))+'</span>'+esc(r.teacher||'You')+'</div><div class="card-actions"><button class="btn preview" data-id="'+esc(r.id)+'">Preview</button><button class="btn btn-quiet open-resource" data-id="'+esc(r.id)+'">Open PDF ↗</button></div></article>').join('');
  $$('.preview').forEach(b=>b.addEventListener('click',()=>openPreview(resources.find(r=>r.id===b.dataset.id))));
  $$('.open-resource').forEach(b=>b.addEventListener('click',()=>openResource(resources.find(r=>r.id===b.dataset.id))));
}
function formatBytes(bytes){if(!Number.isFinite(bytes)||bytes<=0)return'0 B';const units=['B','KB','MB','GB','TB'];const i=Math.min(Math.floor(Math.log(bytes)/Math.log(1024)),units.length-1);return(bytes/1024**i).toFixed(i===0?0:1)+' '+units[i];}
async function updateStorageHelp(fileBytes=0){const help=$('#storageHelp');if(!help)return;try{if(!navigator.storage?.estimate){help.textContent='Available space depends on your browser and device.';return;}const estimate=await navigator.storage.estimate(),free=Math.max(0,(estimate.quota||0)-(estimate.usage||0));if(!estimate.quota){help.textContent='Available space depends on your browser and device.';return;}help.textContent=fileBytes>free?'This file is larger than the browser’s current free-space estimate. You can still try; the estimate is not exact.':formatBytes(free)+' estimated browser storage available · estimate only';}catch{help.textContent='Available space depends on your browser and device.';}}
function showSelectedFile(){const f=$('#resourceFile').files[0];if(!f){$('#fileHelp').textContent='No app-set size cap. PDF files only.';updateStorageHelp();return;}$('#fileHelp').textContent=f.name+' · '+formatBytes(f.size);updateStorageHelp(f.size);}
async function addResource(e){
  e.preventDefault();const title=$('#resourceTitle').value.trim(),grade=Number($('#resourceGrade').value),subject=$('#resourceSubject').value.trim(),desc=$('#resourceDesc').value.trim(),file=$('#resourceFile').files[0];
  if(!title||grade<1||grade>12||!subject){showToast('Add a title, grade, and subject first.');return;}
  if(!file){showToast('Choose a PDF from this PC first.');return;}
  if(file){
    if(file.size<8){showToast('That PDF file is too small to read. Choose another file.');return;}
    if(!file.name.toLowerCase().endsWith('.pdf')){showToast('That file is not a PDF. Choose a file ending in .pdf.');return;}
    try{if((await file.slice(0,5).text())!=='%PDF-'){showToast('This file does not contain a valid PDF header.');return;}}catch{showToast('The browser could not read this file. Try choosing it again.');return;}
  }
  const id=crypto.randomUUID?crypto.randomUUID():'upload-'+Date.now()+'-'+Math.random().toString(16).slice(2);
  const item={id,title,grade,subject,topic:'PDF file',teacher:'You',kind:'blue',desc:desc||'Uploaded PDF from this PC.',fileName:file.name,file};
  const saveButton=e.submitter||e.target.querySelector('button[type="submit"]'),originalLabel=saveButton.textContent;saveButton.disabled=true;saveButton.textContent='Saving PDF…';
  try{if(navigator.storage?.persist){try{await navigator.storage.persist();}catch{}}await dbRequest('uploads','readwrite',s=>s.put(item));}
  catch(err){saveButton.disabled=false;saveButton.textContent=originalLabel;showToast(err.name==='QuotaExceededError'?'Browser storage is full. Free space on this device or try a smaller PDF.':'The PDF could not be saved. Check available browser storage and try again.');return;}
  saveButton.disabled=false;saveButton.textContent=originalLabel;resources.unshift(item);chosenGrade=grade;chosenSubject='all';query='';$('#search').value='';renderSubjects();selectGrade(grade,false);closeModals();e.target.reset();showSelectedFile();$('#library').scrollIntoView({behavior:'smooth'});showToast('PDF saved on this device and added to the library.');
}
function openPreview(r){
  if(!r)return;$('#previewTitle').textContent=r.title;$('#previewSub').textContent=r.subject+' · Grade '+r.grade+' · '+r.topic;const paper=$('#previewPaper');paper.classList.remove('pdf-embed');paper.innerHTML='';openModal('previewModal');
  if(!r.file){paper.textContent='No PDF is attached to this resource.';$('#pageNumber').textContent='No local PDF';return;}
  const src=URL.createObjectURL(r.file);if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=src;paper.classList.add('pdf-embed');const frame=document.createElement('iframe');frame.title='PDF preview: '+r.title;frame.src=src;paper.appendChild(frame);$('#pageNumber').textContent='PDF saved on this device';
}
function openResource(r){if(!r)return;if(r.file){const url=URL.createObjectURL(r.file);const w=window.open(url,'_blank','noopener,noreferrer');if(!w)showToast('Allow pop-ups to open this PDF, or use Preview.');setTimeout(()=>URL.revokeObjectURL(url),60000);return;}openPreview(r);}

async function openAdmin(){
  openModal('adminModal');$('#adminSetup').hidden=true;$('#adminLogin').hidden=true;$('#adminDashboard').hidden=true;
  try{const a=await dbRequest('settings','readonly',s=>s.get('admin'));if(a){$('#adminLoginEmail').value=a.email;$('#adminLogin').hidden=false;}else{$('#adminSetupEmail').value=ADMIN_EMAIL;$('#adminSetup').hidden=false;}}
  catch{showToast('Admin storage is unavailable in this browser.');}
}
function bytesHex(bytes){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
async function passwordHash(password,salt){if(!crypto.subtle)throw new Error('Secure password storage is unavailable; open this page from localhost or HTTPS.');const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:240000,hash:'SHA-256'},key,256);}
async function createAdmin(e){
  e.preventDefault();const email=$('#adminSetupEmail').value.trim().toLowerCase(),pass=$('#adminSetupPassword').value,confirmPass=$('#adminSetupConfirm').value;
  if(pass.length<10){showToast('Use a password with at least 10 characters.');return;}if(pass!==confirmPass){showToast('The passwords do not match.');return;}
  try{const salt=crypto.getRandomValues(new Uint8Array(16));const hash=await passwordHash(pass,salt);await dbRequest('settings','readwrite',s=>s.put({id:'admin',email,salt:bytesHex(salt),hash:bytesHex(hash)}));e.target.reset();$('#adminLoginEmail').value=email;$('#adminSetup').hidden=true;$('#adminLogin').hidden=false;showToast('Admin account created. Sign in with the password you chose.');}
  catch(err){showToast(err.message||'The admin account could not be saved.');}
}
async function loginAdmin(e){
  e.preventDefault();try{const account=await dbRequest('settings','readonly',s=>s.get('admin'));if(!account){await openAdmin();return;}const email=$('#adminLoginEmail').value.trim().toLowerCase(),pass=$('#adminLoginPassword').value;if(email!==account.email){showToast('That admin email was not found on this device.');return;}const hash=bytesHex(await passwordHash(pass,Uint8Array.from(account.salt.match(/../g),x=>parseInt(x,16))));if(hash!==account.hash){showToast('Password did not match. Try again.');return;}adminIsSignedIn=true;$('#adminLoginPassword').value='';$('#adminLogin').hidden=true;$('#adminDashboard').hidden=false;renderAdminRows();}
  catch(err){showToast(err.message||'Could not sign in. Try again.');}
}
function renderAdminRows(){
  if(!adminIsSignedIn)return;const g=$('#adminGradeFilter').value;const uploads=resources.filter(r=>g==='all'||String(r.grade)===g);$('#adminStats').textContent=resources.length+' uploaded resource'+(resources.length===1?'':'s')+' · '+esc(ADMIN_EMAIL);
  $('#adminRows').innerHTML=uploads.length?uploads.map(r=>'<div class="admin-row"><div><strong>'+esc(r.title)+'</strong><small>Grade '+r.grade+' · '+esc(r.subject)+' · Saved on this PC</small></div><button class="btn" data-delete="'+esc(r.id)+'">Remove</button></div>').join(''):'<div class="admin-empty">No teacher-added resources for this grade.</div>';
  $$('[data-delete]').forEach(b=>b.addEventListener('click',async()=>{const r=resources.find(x=>x.id===b.dataset.delete);if(!r||!confirm('Remove “'+r.title+'” from this browser’s EduDrive library?'))return;try{await dbRequest('uploads','readwrite',s=>s.delete(r.id));resources.splice(resources.indexOf(r),1);renderSubjects();render();renderAdminRows();showToast('Resource removed from this browser.');}catch{showToast('Could not remove that resource. Try again.');}}));
}

function toggleVoice(){
  if(listening){recognizer&&recognizer.stop();return;}const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Rec){showToast('Voice commands are not available in this browser.');return;}
  recognizer=new Rec();recognizer.lang='en-US';recognizer.interimResults=false;recognizer.maxAlternatives=1;
  recognizer.onstart=()=>{listening=true;$('#voiceStatus').classList.add('listening');$('#voiceStatus span').textContent='Listening…';$('#voiceBtn').textContent='Stop listening';};
  recognizer.onend=()=>{listening=false;$('#voiceStatus').classList.remove('listening');$('#voiceStatus span').textContent='Voice off';$('#voiceBtn').textContent='Turn on voice';};
  recognizer.onerror=()=>showToast('Microphone access was not available. Use search or the grade buttons.');recognizer.onresult=e=>handleVoice(e.results[0][0].transcript);try{recognizer.start();}catch{showToast('Voice control could not start. Try again.');}
}
function handleVoice(s){const t=s.toLowerCase(),m=t.match(/grade\s*(\d{1,2})/);if(m&&Number(m[1])>=1&&Number(m[1])<=12){selectGrade(Number(m[1]),false);showToast('Showing Grade '+Number(m[1])+'.');return;}const f=t.match(/(?:search for|find)\s+(.+)/);if(f){$('#search').value=f[1];query=f[1].toLowerCase();render();showToast('Searching for “'+f[1]+'”.');return;}if(t.includes('clear search')||t.includes('show all grades')){selectGrade(0,false);$('#search').value='';query='';render();showToast('Showing all grades and resources.');return;}if(t.includes('open first')){const first=$('#cards .preview');if(first){first.click();showToast('Opening the first lesson preview.');}else showToast('No lesson matches the current filters.');return;}showToast('Try “Grade 6”, “Find fractions”, or “Open first”.');}

async function startEye(){
  if(eyeStream)return;if(handStream)await stopHand();if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){$('#eyeStatus').textContent='Camera access needs HTTPS or localhost in a current browser.';showToast('Use localhost or HTTPS to enable eye control.');return;}
  $('#enableEye').disabled=true;$('#eyeStatus').textContent='Requesting camera permission…';
  try{
    eyeStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480}}});
    const video=$('#eyeVideo');video.srcObject=eyeStream;await video.play();$('#eyeStatus').textContent='Loading the on-device eye tracker…';
    const mp=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs');
    const vision=await mp.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm');
    const opts={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',delegate:'GPU'},runningMode:'VIDEO',numFaces:1,minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5};
    try{faceLandmarker=await mp.FaceLandmarker.createFromOptions(vision,opts);}catch{opts.baseOptions.delegate='CPU';faceLandmarker=await mp.FaceLandmarker.createFromOptions(vision,opts);}
    $('#calibrateEye').disabled=false;$('#eyeStatus').textContent='Camera ready. Calibrate at five points for smoother movement.';$('#eyeHudStatus').textContent='Camera on · calibrate';$('#eyeHud').hidden=false;$('#eyeVideo').classList.add('tracking');eyeHistory=[];eyeLastVideoTime=-1;eyeRaf=requestAnimationFrame(eyeLoop);
  }catch(err){await stopEye();$('#enableEye').disabled=false;$('#eyeStatus').textContent='Eye control could not start. Check camera permission and internet access, then retry.';showToast(err.name==='NotAllowedError'?'Allow camera access in the browser, then try again.':'Eye tracker could not load. Check your internet connection and retry.');}
}
function eyeRatio(iris,a,b){const low=Math.min(a.x,b.x),width=Math.max(.001,Math.abs(a.x-b.x));return (iris.x-low)/width;}
function eyeLoop(now){
  if(!eyeStream||!faceLandmarker)return;const v=$('#eyeVideo');
  if(v.readyState>=2&&v.currentTime!==eyeLastVideoTime&&now-eyeLastInfer>=30){eyeLastVideoTime=v.currentTime;eyeLastInfer=now;try{const result=faceLandmarker.detectForVideo(v,now),lm=result.faceLandmarks?.[0];if(lm&&lm.length>=478){const gaze={x:(eyeRatio(lm[468],lm[33],lm[133])+eyeRatio(lm[473],lm[362],lm[263]))/2,y:(lm[468].y+lm[473].y)/2};eyeRaw=gaze;eyeHistory.push(gaze);if(eyeHistory.length>80)eyeHistory.shift();$('#eyeStatus').textContent=calibrationActive?'Look at each point and click it.':'Face tracked · on-device processing';}}catch{}}
  if(eyeMap&&eyeRaw){const target=mapGaze(eyeRaw);const dt=Math.min(.1,Math.max(.01,(now-(eyeLoop.lastTime||now))/1000));eyeLoop.lastTime=now;const alpha=1-Math.exp(-dt/.075);eyeSmooth.x+=(target.x-eyeSmooth.x)*alpha;eyeSmooth.y+=(target.y-eyeSmooth.y)*alpha;const x=Math.max(8,Math.min(innerWidth-8,eyeSmooth.x)),y=Math.max(8,Math.min(innerHeight-8,eyeSmooth.y));$('#eyeCursor').classList.add('active');$('#eyeCursor').style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';if(!calibrationActive)updateDwell(x,y,now);}
  eyeRaf=requestAnimationFrame(eyeLoop);
}
function mapGaze(g){return{x:eyeMap.x[0]*g.x+eyeMap.x[1]*g.y+eyeMap.x[2],y:eyeMap.y[0]*g.x+eyeMap.y[1]*g.y+eyeMap.y[2]};}
function beginCalibration(){if(!eyeStream||eyeHistory.length<8){showToast('Wait until your face is detected, then calibrate.');return;}calibrationSamples=[];calibrationIndex=0;calibrationActive=true;$('#eyeModal').classList.remove('open');$('#calibrationOverlay').classList.add('active');placeCalibrationDot();}
const calibrationTargets=[[.08,.09],[.92,.09],[.5,.5],[.08,.91],[.92,.91]];
function placeCalibrationDot(){const [x,y]=calibrationTargets[calibrationIndex];$('#calibrationDot').style.left=(x*100)+'vw';$('#calibrationDot').style.top=(y*100)+'vh';$('#calibrationStep').textContent='Point '+(calibrationIndex+1)+' of 5';}
function recordCalibrationPoint(){if(eyeHistory.length<8){showToast('Hold your gaze steady until the camera detects your eyes.');return;}const recent=eyeHistory.slice(-24),avg=recent.reduce((a,p)=>({x:a.x+p.x/recent.length,y:a.y+p.y/recent.length}),{x:0,y:0});calibrationSamples.push({g:avg,target:calibrationTargets[calibrationIndex]});calibrationIndex++;if(calibrationIndex<calibrationTargets.length){placeCalibrationDot();return;}try{eyeMap={x:fitAxis('x'),y:fitAxis('y')};eyeSmooth={x:innerWidth/2,y:innerHeight/2};$('#eyeHudStatus').textContent='Eye control on · dwell to click';endCalibration();showToast('Eye control calibrated. Dwell on a button for 1.1 seconds to activate it.');}catch{endCalibration();showToast('Calibration did not settle. Improve lighting and try the five points again.');}}
function fitAxis(axis){const rows=calibrationSamples.map(s=>[s.g.x,s.g.y,1]),target=calibrationSamples.map(s=>s.target[axis]* (axis==='x'?innerWidth:innerHeight));const m=Array.from({length:3},(_,i)=>Array.from({length:4},(_,j)=>j<3?rows.reduce((sum,r)=>sum+r[i]*r[j],0):rows.reduce((sum,r,k)=>sum+r[i]*target[k],0)));for(let i=0;i<3;i++){let pivot=i;for(let j=i+1;j<3;j++)if(Math.abs(m[j][i])>Math.abs(m[pivot][i]))pivot=j;[m[i],m[pivot]]=[m[pivot],m[i]];const d=m[i][i];if(Math.abs(d)<1e-8)throw new Error('Calibration points were too similar.');for(let j=i;j<4;j++)m[i][j]/=d;for(let k=0;k<3;k++)if(k!==i){const f=m[k][i];for(let j=i;j<4;j++)m[k][j]-=f*m[i][j];}}return[m[0][3],m[1][3],m[2][3]];}
function endCalibration(){$('#calibrationOverlay').classList.remove('active');calibrationActive=false;}
function updateDwell(x,y,now){const c=$('#eyeCursor'),el=document.elementFromPoint(x,y),target=el?.closest('button,a,[role="button"],input,select,textarea');if(!target){dwellTarget=null;dwellStart=0;lastClickedTarget=null;c.classList.remove('dwell');c.style.setProperty('--dwell-progress','0%');return;}if(target!==dwellTarget){dwellTarget=target;dwellStart=now;c.classList.remove('dwell');}const progress=Math.max(0,Math.min(100,(now-dwellStart)/11));c.style.setProperty('--dwell-progress',progress+'%');if(now-dwellStart>200&&now>dwellCooldown)c.classList.add('dwell');if(now-dwellStart>1100&&now>dwellCooldown&&target!==lastClickedTarget){lastClickedTarget=target;dwellCooldown=now+500;target.click();dwellStart=now;}}
async function stopEye(){cancelAnimationFrame(eyeRaf);eyeRaf=0;endCalibration();if(eyeStream){eyeStream.getTracks().forEach(t=>t.stop());eyeStream=null;}if(faceLandmarker){try{faceLandmarker.close();}catch{}faceLandmarker=null;}$('#eyeVideo').srcObject=null;$('#eyeVideo').classList.remove('tracking');$('#eyeHud').hidden=true;$('#eyeCursor').classList.remove('active','dwell');eyeMap=null;eyeRaw=null;eyeHistory=[];$('#enableEye').disabled=false;$('#eyeStatus').textContent='Camera is off.';}
async function startHand(){
  if(handStream)return;if(eyeStream)await stopEye();if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){$('#handStatus').textContent='Camera access needs HTTPS or localhost in a current browser.';showToast('Use localhost or HTTPS to enable hand control.');return;}
  $('#enableHand').disabled=true;$('#handStatus').textContent='Requesting camera permission…';
  try{
    handStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480}}});
    const video=$('#handVideo');video.srcObject=handStream;await video.play();$('#handStatus').textContent='Loading the on-device hand tracker…';
    const mp=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs');
    const vision=await mp.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm');
    const opts={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:'GPU'},runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.5};
    try{handLandmarker=await mp.HandLandmarker.createFromOptions(vision,opts);}catch{opts.baseOptions.delegate='CPU';handLandmarker=await mp.HandLandmarker.createFromOptions(vision,opts);}
    $('#handStatus').textContent='Show one hand. Point with your index finger; pinch to click.';$('#handHudStatus').textContent='Show your hand';$('#handHud').hidden=false;video.classList.add('tracking');handLastVideoTime=-1;handLastInfer=0;handLastDetected=0;handPinching=false;handClickCooldown=0;handLoop.lastTime=0;handRaf=requestAnimationFrame(handLoop);
  }catch(err){await stopHand();$('#enableHand').disabled=false;$('#handStatus').textContent='Hand control could not start. Check camera permission and internet access, then retry.';showToast(err.name==='NotAllowedError'?'Allow camera access in the browser, then try again.':'Hand tracker could not load. Check your internet connection and retry.');}
}
function handLoop(now){
  if(!handStream||!handLandmarker)return;const video=$('#handVideo'),cursor=$('#handCursor');
  if(video.readyState>=2&&video.currentTime!==handLastVideoTime&&now-handLastInfer>=30){handLastVideoTime=video.currentTime;handLastInfer=now;try{const result=handLandmarker.detectForVideo(video,now),landmarks=result.landmarks?.[0];if(landmarks&&landmarks.length>=21){handLastDetected=now;const tip=landmarks[8],thumb=landmarks[4],span=Math.max(.001,Math.hypot(landmarks[0].x-landmarks[9].x,landmarks[0].y-landmarks[9].y)),pinchRatio=Math.hypot(tip.x-thumb.x,tip.y-thumb.y)/span,pinching=handPinching?pinchRatio<.34:pinchRatio<.22;const targetX=(1-tip.x)*innerWidth,targetY=tip.y*innerHeight,dt=Math.min(.1,Math.max(.01,(now-(handLoop.lastTime||now))/1000)),alpha=1-Math.exp(-dt/.08);handLoop.lastTime=now;handSmooth.x+=(targetX-handSmooth.x)*alpha;handSmooth.y+=(targetY-handSmooth.y)*alpha;const x=Math.max(8,Math.min(innerWidth-8,handSmooth.x)),y=Math.max(8,Math.min(innerHeight-8,handSmooth.y));cursor.classList.add('active');cursor.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';cursor.classList.toggle('pinching',pinching);if(pinching&&!handPinching&&now>handClickCooldown){handClickAt(x,y);handClickCooldown=now+450;}handPinching=pinching;const status=pinching?'Pinch detected · click':'Hand control on · point to move';$('#handHudStatus').textContent=status;$('#handStatus').textContent='Hand detected · point with index, pinch thumb and index to click.';}}catch{}}
  if(handLastDetected===0||now-handLastDetected>500){cursor.classList.remove('active','pinching');if(handPinching&&now-handLastDetected>500)handPinching=false;$('#handHudStatus').textContent='Show your hand';$('#handStatus').textContent='No hand detected yet. Show one hand clearly to the camera.';}
  handRaf=requestAnimationFrame(handLoop);
}
function handClickAt(x,y){const el=document.elementFromPoint(x,y)?.closest('button,a,[role="button"],input:not([type="file"]),select,textarea');if(el&&!el.disabled)el.click();}
async function stopHand(){cancelAnimationFrame(handRaf);handRaf=0;if(handStream){handStream.getTracks().forEach(t=>t.stop());handStream=null;}if(handLandmarker){try{handLandmarker.close();}catch{}handLandmarker=null;}$('#handVideo').srcObject=null;$('#handVideo').classList.remove('tracking');$('#handHud').hidden=true;$('#handCursor').classList.remove('active','pinching');handPinching=false;handLastDetected=0;$('#enableHand').disabled=false;$('#handStatus').textContent='Camera is off.';}
window.addEventListener('beforeunload',()=>{if(eyeStream)eyeStream.getTracks().forEach(t=>t.stop());if(handStream)handStream.getTracks().forEach(t=>t.stop());if(faceLandmarker){try{faceLandmarker.close();}catch{}}if(handLandmarker){try{handLandmarker.close();}catch{}}if(previewUrl)URL.revokeObjectURL(previewUrl);});
init();
