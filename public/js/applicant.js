// Applicant dashboard. State S comes from GET /api/student; every action calls the API then reloads S.
let U=null,S=null,tab='profile',q='',qm='',ql='';
const TABS=[['profile','My Profile'],['major','Select Major'],['docs','Documents'],['pay','Payment'],['smajor','Search Major'],['slec','Search Lecturer'],['enroll','Enrollment'],['schedule','My Schedule']];
const STEPS=TABS.filter(t=>['profile','major','docs','pay','enroll'].includes(t[0])); // the admission steps shown in the progress bar
const DAY_NAMES={Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday'};
const go=t=>{tab=t;draw()};
const editable=()=>S.application.status=='draft'||S.application.status=='revision';
async function refresh(){S=await api('/student');draw()}

function draw(){const a=S.application,p=S.payment;
 const dn={profile:!!(a.phone&&a.address),major:!!a.major_id,docs:a.status=='valid',pay:!!p&&p.status=='approved',enroll:S.enrollments.some(e=>e.status=='confirmed')};
 const stp='<div class="c"><div class="stp">'+STEPS.map((t,i)=>`<div class="st"><div class="dot ${dn[t[0]]?'dn':t[0]==tab?'cu':''}">${dn[t[0]]?'✓':i+1}</div><div style="font-weight:${t[0]==tab?700:500}">${t[1]}</div></div>`).join('')+'</div></div>';
 const body={profile:vProfile,major:vMajor,docs:vDocs,pay:vPay,smajor:vSMajor,slec:vSLec,enroll:vEnroll,schedule:vSchedule}[tab](a,p,dn);
 layout('Applicant',TABS,tab,TABS.find(t=>t[0]==tab)[1],`Admission ID: ${esc(a.code)} · Batch ${esc(a.batch)}`,stp+body,tag(a.status));
 if(tab=='enroll'&&dn.pay)list();if(tab=='smajor'&&dn.pay)listMajors();if(tab=='slec'&&dn.pay)listLecs()}

function vProfile(a){return `<div class="c col" style="max-width:640px"><h2>Personal data</h2>
<div><label for="fn">Full name</label><input id="fn" maxlength="100" value="${esc(S.user.name)}"></div>
<div><label for="em">Email</label><input id="em" value="${esc(S.user.email)}" disabled></div>
<div><label for="ph">Phone</label><input id="ph" maxlength="20" inputmode="tel" value="${esc(a.phone)}"></div>
<div><label for="ad">Address</label><input id="ad" maxlength="300" value="${esc(a.address)}"></div>
<div><button class="b p" onclick="saveProfile()">Save profile</button></div></div>`}
const saveProfile=act(async()=>{
 await api('/student/profile',{method:'PUT',body:{name:$('#fn').value,phone:$('#ph').value,address:$('#ad').value}});
 tab='major';await refresh()});

function vMajor(a){const lk=!editable();
 return `<div class="c col"><h2>Choose your major</h2>`+(lk?'<div class="al wt">Your major is locked because your documents have been submitted.</div>':'')+`<div class="g">`+S.majors.map(m=>{const me=a.major_id==m.id,full=m.used>=m.quota;
  return `<div class="row f1" style="${me?'border:2px solid #14295C':''}"><div><b>${esc(m.name)}</b><div class="mu" style="font-size:13px">Faculty of ${esc(m.faculty)} · ${m.used}/${m.quota} seats · Fee ${rp(m.fee)}</div></div><button class="b s ${me?'p':''}" ${lk||(full&&!me)?'disabled':''} onclick="pick(${m.id})">${me?'Selected':full?'Full':'Select'}</button></div>`}).join('')+'</div></div>'}
const pick=act(async id=>{await api('/student/major',{method:'PUT',body:{majorId:id}});tab='docs';await refresh()});

function vDocs(a){const ed=editable();
 return `<div class="c col"><h2>Required documents</h2>`+
 (a.status=='revision'?`<div class="al er"><b>Revision requested:</b> ${esc(a.note)||'Please upload clearer documents.'}</div>`:'')+
 (a.status=='review'?'<div class="al wt">Your documents are being verified by admin.</div>':'')+
 (a.status=='valid'?'<div class="al ok">All documents are valid. An invoice has been generated in Payment.</div>':'')+
 S.documents.map(d=>`<div class="row"><div><b>${esc(d.label)}</b><div class="mu" style="font-size:13px">${d.file?`<a href="${esc(d.file.url)}">${esc(d.file.name)}</a>`:'PDF, JPG or PNG, max 5 MB'}</div></div>${ed?`<input type="file" accept=".pdf,.jpg,.jpeg,.png" style="width:auto;height:auto;border:0" aria-label="Upload ${esc(d.label)}" onchange="up('${d.type}',this)">`:tag(!d.file?'pending':a.status)}</div>`).join('')+
 (ed?`<div><button class="b p" onclick="submitDocs()">Submit for verification</button></div>`:'')+'</div>'}
const up=act(async(type,el)=>{const f=el.files[0];if(!f)return;
 if(f.size>5*1024*1024){el.value='';return alert('Max 5 MB')}
 const fd=new FormData();fd.append('file',f);
 try{await api('/student/documents/'+type,{method:'POST',form:fd})}catch(e){el.value='';throw e}
 await refresh()});
const submitDocs=act(async()=>{const a=S.application;
 if(!a.phone||!a.address){alert('Please complete your phone and address first.');return go('profile')}
 await api('/student/submit',{method:'POST'});await refresh()});

function vPay(a,p){if(!p)return `<div class="c"><h2>Payment</h2><p class="mu">Your invoice will be generated after admin verifies your documents.</p></div>`;
 return `<div class="c col" style="max-width:640px"><h2>Invoice ${esc(p.invoice_no)}</h2><div class="g" style="justify-content:space-between"><span class="mu">Registration fee</span><b>${rp(p.amount)}</b></div><div>Status: ${tag(p.status)}</div>`+
 (p.status=='pending'||p.status=='rejected'?`${p.status=='rejected'?'<div class="al er">Payment rejected. Please retry.</div>':''}<div><label for="pm">Method</label><select id="pm">${S.payMethods.map(m=>`<option>${esc(m)}</option>`).join('')}</select></div><div><button class="b p" onclick="pay()">Pay now</button></div>`:'')+
 (p.status=='paid'?'<div class="al wt">Payment submitted. Waiting for admin approval.</div>':'')+
 (p.status=='approved'?`<div class="al ok"><b>Receipt:</b> paid ${rp(p.amount)} via ${esc(p.method)} on ${esc(p.paid_at)}. </div><div class="mu">Next: look up majors and lecturers, then enroll in your classes.</div><div class="g"><button class="b p" onclick="go('smajor')">Search Major</button><button class="b" onclick="go('slec')">Search Lecturer</button><button class="b" onclick="go('enroll')">Go to Enrollment</button></div>`:'')+'</div>'}
const pay=act(async()=>{await api('/student/pay',{method:'POST',body:{method:$('#pm').value}});await refresh()});

// ---- Search Major / Search Lecturer (open after payment is approved)
const locked='<div class="c"><h2>Locked</h2><p class="mu">Complete payment first. After admin approves it you can look up majors and lecturers here.</p></div>';
const clsLine=c=>`<div class="mu" style="font-size:13px">${esc(c.course_code)} ${esc(c.course)} · ${c.credits} SKS · ${esc(c.day)} ${esc(c.start_time)}-${esc(c.end_time)} · Room ${esc(c.room)}</div>`;
// Jump to Enrollment with the class list already filtered
const findClass=t=>{q=t;go('enroll')};

function vSMajor(a,p,dn){if(!dn.pay)return locked;
 return `<div class="c col"><h2>Search major</h2><div class="mu" style="font-size:13px">See every major, its classes and lecturers. You can only enroll in classes of your own major.</div><input id="qm" placeholder="Search major, faculty, course or lecturer" value="${esc(qm)}" oninput="qm=this.value;listMajors()" aria-label="Search majors"><div id="ml" class="col"></div></div>`}
function listMajors(){const x=qm.toLowerCase(),mine=S.application.major_id;
 const rows=S.catalog.majors.filter(m=>[m.code,m.name,m.faculty,...m.lecturers,...m.classes.map(c=>c.course+' '+c.course_code)].join(' ').toLowerCase().includes(x));
 $('#ml').innerHTML=rows.map(m=>{const me=m.id==mine,sks=m.classes.reduce((n,c)=>n+c.credits,0);
  return `<div class="row" style="flex-direction:column;align-items:stretch;gap:8px;${me?'border:2px solid #14295C':''}"><div class="g" style="justify-content:space-between;align-items:center"><div><b>${esc(m.name)}</b> <span class="mu" style="font-size:13px">${esc(m.code)}</span>${me?' <span class="tag ok">Your major</span>':''}<div class="mu" style="font-size:13px">Faculty of ${esc(m.faculty)} · Fee ${rp(m.fee)} · ${m.classes.length} class(es), ${sks} SKS · Lecturers: ${esc(m.lecturers.join(', ')||'-')}</div></div>${me?`<button class="b p s" onclick="go('enroll')">Enroll classes</button>`:''}</div>`+
  (m.classes.length?`<div class="col" style="gap:4px;padding-left:12px;border-left:3px solid #E3E8F2">${m.classes.map(c=>`<div><b style="font-size:14px">${esc(c.course)}</b> <span class="mu" style="font-size:13px">· ${esc(c.lecturer)}</span>${clsLine(c)}</div>`).join('')}</div>`:'<div class="mu" style="font-size:13px">No class scheduled yet.</div>')+'</div>'}).join('')||'<div class="mu">No major matches your search.</div>'}

function vSLec(a,p,dn){if(!dn.pay)return locked;
 return `<div class="c col"><h2>Search lecturer</h2><div class="mu" style="font-size:13px">Find a lecturer by name, code, specialization, major or course, and see the classes they teach.</div><input id="ql" placeholder="Search lecturer, specialization, major or course" value="${esc(ql)}" oninput="ql=this.value;listLecs()" aria-label="Search lecturers"><div id="ll" class="col"></div></div>`}
function listLecs(){const x=ql.toLowerCase(),mine=S.application.major_id;
 const rows=S.catalog.lecturers.filter(l=>[l.code,l.name,l.specialization,l.major,l.email,...l.classes.map(c=>c.course+' '+c.course_code)].join(' ').toLowerCase().includes(x));
 $('#ll').innerHTML=rows.map(l=>{const own=l.classes.some(c=>c.major_id==mine);
  return `<div class="row" style="flex-direction:column;align-items:stretch;gap:8px"><div class="g" style="justify-content:space-between;align-items:center"><div><b>${esc(l.name)}</b> <span class="mu" style="font-size:13px">${esc(l.code)}</span><div class="mu" style="font-size:13px">${esc(l.specialization||'-')}${l.major?' · '+esc(l.major):''}${l.email?` · <a href="mailto:${esc(l.email)}">${esc(l.email)}</a>`:''} · ${l.classes.length} class(es), ${l.credits} SKS</div></div>${own?`<button class="b p s" onclick="findClass(S.catalog.lecturers.find(x=>x.id==${l.id}).name)">See classes to enroll</button>`:''}</div>`+
  (l.classes.length?`<div class="col" style="gap:4px;padding-left:12px;border-left:3px solid #E3E8F2">${l.classes.map(c=>`<div><b style="font-size:14px">${esc(c.course)}</b> <span class="mu" style="font-size:13px">· ${esc(c.major)}${c.major_id==mine?' (your major)':''}</span>${clsLine(c)}</div>`).join('')}</div>`:'<div class="mu" style="font-size:13px">Not teaching any class yet.</div>')+'</div>'}).join('')||'<div class="mu">No lecturer matches your search.</div>'}

const credits=()=>S.enrollments.filter(e=>e.status!='rejected').reduce((n,e)=>n+e.credits,0);
function vEnroll(a,p,dn){if(!dn.pay)return '<div class="c"><h2>Enrollment locked</h2><p class="mu">Complete payment first.</p></div>';
 const c=credits();
 return `<div class="g" style="align-items:flex-start"><div class="c col" style="flex:2;min-width:300px"><h2>Available classes</h2><div class="mu" style="font-size:13px">Classes that overlap a class you already took cannot be taken. Maximum ${S.maxCredits} credits (SKS).</div><input id="qs" placeholder="Search course, code or lecturer" value="${esc(q)}" oninput="q=this.value;list()" aria-label="Search classes"><div id="cl" class="col"></div></div>
 <div class="c col f1"><h2>My enrollment</h2><div class="mu">${c} / ${S.maxCredits} credits (SKS)</div>${S.enrollments.length?S.enrollments.map(e=>`<div class="row"><div><b>${esc(e.course)}</b><div class="mu" style="font-size:13px">${esc(e.course_code)} · ${e.credits} SKS · ${esc(e.day)} ${esc(e.start_time)}-${esc(e.end_time)}</div></div><div class="acts" style="align-items:center">${tag(e.status)}${e.status=='pending'?`<button class="b s" onclick="cancelEnr(${e.id})">Cancel</button>`:''}</div></div>`).join(''):'<div class="mu">No class yet.</div>'}</div></div>`}
// Does this class overlap one of my active classes?
const clashOf=s=>S.enrollments.find(e=>e.status!='rejected'&&e.schedule_id!==s.id&&e.day===s.day&&e.start_time<s.end_time&&s.start_time<e.end_time);
function list(){const x=q.toLowerCase(),c=credits();
 $('#cl').innerHTML=S.classes.filter(s=>(s.course+s.course_code+s.lecturer).toLowerCase().includes(x)).map(s=>{const full=s.taken>=s.quota,clash=!s.mine&&clashOf(s),over=!s.mine&&c+s.credits>S.maxCredits;
  const why=full?'Full':clash?`Clashes with ${clash.course}`:over?'Over credit limit':'';
  return `<div class="row"><div><b>${esc(s.course)}</b> <span class="mu" style="font-size:13px">${esc(s.course_code)} · ${s.credits} SKS</span><div class="mu" style="font-size:13px">${esc(s.lecturer)} · ${esc(s.day)} ${esc(s.start_time)}-${esc(s.end_time)} · Room ${esc(s.room)}</div>${why&&!full?`<div style="font-size:13px;color:#8E1621">${esc(why)}</div>`:''}</div><div class="g" style="gap:12px;align-items:center"><span class="tag ${full?'er':'ok'}">${full?'Full':'Open'}</span><span class="mu" style="font-size:13px">${s.taken}/${s.quota}</span><button class="b p s" ${why||s.mine?'disabled':''} onclick="enr(${s.id})">${s.mine?'Enrolled':'Enroll'}</button></div></div>`}).join('')||'<div class="mu">No class available for your major.</div>'}
const enr=act(async id=>{await api('/student/enrollments',{method:'POST',body:{scheduleId:id}});await refresh()});
const cancelEnr=act(async id=>{if(!confirm('Cancel this enrollment?'))return;await api('/student/enrollments/'+id,{method:'DELETE'});await refresh()});

// Weekly timetable of the classes the student holds (pending + confirmed)
function vSchedule(a,p,dn){const mine=S.enrollments.filter(e=>e.status!='rejected');
 if(!mine.length)return `<div class="c col"><h2>My weekly schedule</h2><p class="mu">${dn.pay?'You have not enrolled in any class yet.':'Complete payment first, then enroll in your classes.'}</p>${dn.pay?'<div><button class="b p" onclick="go(\'enroll\')">Go to Enrollment</button></div>':''}</div>`;
 const days=Object.keys(DAY_NAMES).filter(d=>mine.some(e=>e.day===d));
 return `<div class="c col"><div class="t"><h2>My weekly schedule</h2><div class="mu">${mine.length} class(es) · ${credits()} credits (SKS)</div></div>`+
  days.map(d=>`<div class="col" style="gap:8px"><b>${DAY_NAMES[d]}</b>${mine.filter(e=>e.day===d).map(e=>`<div class="row"><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><b style="min-width:110px">${esc(e.start_time)} – ${esc(e.end_time)}</b><div><b>${esc(e.course)}</b><div class="mu" style="font-size:13px">${esc(e.course_code)} · ${e.credits} SKS · ${esc(e.lecturer)} · Room ${esc(e.room)}</div></div></div>${tag(e.status)}</div>`).join('')}</div>`).join('')+
  `<div class="mu" style="font-size:13px">"Pending" classes still need admin verification.</div></div>`}

act(async()=>{U=await guard('student');if(U)await refresh()})();
