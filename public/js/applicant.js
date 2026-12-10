// Applicant dashboard. State S comes from GET /api/student; every action calls the API then reloads S.
let U=null,S=null,tab='profile',q='';
const TABS=[['profile','My Profile'],['major','Select Major'],['docs','Documents'],['pay','Payment'],['enroll','Enrollment']];
const go=t=>{tab=t;draw()};
const editable=()=>S.application.status=='draft'||S.application.status=='revision';
async function refresh(){S=await api('/student');draw()}

function draw(){const a=S.application,p=S.payment;
 const dn={profile:!!(a.phone&&a.address),major:!!a.major_id,docs:a.status=='valid',pay:!!p&&p.status=='approved',enroll:S.enrollments.some(e=>e.status=='confirmed')};
 const stp='<div class="c"><div class="stp">'+TABS.map((t,i)=>`<div class="st"><div class="dot ${dn[t[0]]?'dn':t[0]==tab?'cu':''}">${dn[t[0]]?'✓':i+1}</div><div style="font-weight:${t[0]==tab?700:500}">${t[1]}</div></div>`).join('')+'</div></div>';
 const body={profile:vProfile,major:vMajor,docs:vDocs,pay:vPay,enroll:vEnroll}[tab](a,p,dn);
 layout('Applicant',TABS,tab,TABS.find(t=>t[0]==tab)[1],`Admission ID: ${esc(a.code)} · Batch ${esc(a.batch)}`,stp+body,tag(a.status));
 if(tab=='enroll'&&dn.pay)list()}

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
 S.documents.map(d=>`<div class="row"><div><b>${esc(d.label)}</b><div class="mu" style="font-size:13px">${d.file?`<a href="/api/documents/${d.file.id}">${esc(d.file.name)}</a>`:'PDF, JPG or PNG, max 5 MB'}</div></div>${ed?`<input type="file" accept=".pdf,.jpg,.jpeg,.png" style="width:auto;height:auto;border:0" aria-label="Upload ${esc(d.label)}" onchange="up('${d.type}',this)">`:tag(!d.file?'pending':a.status)}</div>`).join('')+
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
 (p.status=='approved'?`<div class="al ok"><b>Receipt:</b> paid ${rp(p.amount)} via ${esc(p.method)} on ${esc(p.paid_at)}. You can now enroll in classes.</div>`:'')+'</div>'}
const pay=act(async()=>{await api('/student/pay',{method:'POST',body:{method:$('#pm').value}});await refresh()});

function vEnroll(a,p,dn){if(!dn.pay)return '<div class="c"><h2>Enrollment locked</h2><p class="mu">Complete payment first.</p></div>';
 return `<div class="g" style="align-items:flex-start"><div class="c col" style="flex:2;min-width:300px"><h2>Available classes</h2><input id="qs" placeholder="Search class or lecturer" value="${esc(q)}" oninput="q=this.value;list()" aria-label="Search classes"><div id="cl" class="col"></div></div>
 <div class="c col f1"><h2>My enrollment</h2>${S.enrollments.length?S.enrollments.map(e=>`<div class="row"><span>${esc(e.course)}</span>${tag(e.status)}</div>`).join(''):'<div class="mu">No class yet.</div>'}</div></div>`}
function list(){const x=q.toLowerCase();
 $('#cl').innerHTML=S.classes.filter(s=>(s.course+s.lecturer).toLowerCase().includes(x)).map(s=>{const full=s.taken>=s.quota;
  return `<div class="row"><div><b>${esc(s.course)}</b><div class="mu" style="font-size:13px">${esc(s.lecturer)} · ${esc(s.day)} ${esc(s.time)} · Room ${esc(s.room)}</div></div><div class="g" style="gap:12px;align-items:center"><span class="tag ${full?'er':'ok'}">${full?'Full':'Open'}</span><span class="mu" style="font-size:13px">${s.taken}/${s.quota}</span><button class="b p s" ${full||s.mine?'disabled':''} onclick="enr(${s.id})">${s.mine?'Enrolled':'Enroll'}</button></div></div>`}).join('')||'<div class="mu">No class available for your major.</div>'}
const enr=act(async id=>{await api('/student/enrollments',{method:'POST',body:{scheduleId:id}});await refresh()});

act(async()=>{U=await guard('student');if(U)await refresh()})();
