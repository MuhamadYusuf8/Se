// Admin dashboard. Each tab loads its data from /api/admin/... and re-renders after every action.
let U=null,D=null,tab='adm';
const TABS=[['adm','Admissions'],['pay','Payments'],['enr','Enrollments'],['maj','Majors'],['lec','Lecturers'],['sch','Schedules'],['db','Database']];
let schMajor='';
const URL_OF={adm:'admissions',pay:'payments',enr:'enrollments',maj:'majors',lec:'lecturers',sch:'schedules',db:'database'};
const go=t=>{tab=t;load()};
const load=act(async()=>{const t=tab,d=await api('/admin/'+URL_OF[t]);if(t===tab){D=d;draw()}});

function draw(){let h='';const t=TABS.find(x=>x[0]==tab)[1];
 if(tab=='adm'){const s=D.stats;
  h=`<div class="g">${[['Total',s.total],['Awaiting verification',s.review],['Revision requested',s.revision],['Verified',s.valid]].map(x=>`<div class="c f1" style="padding:20px"><div class="mu" style="font-size:13px;font-weight:600">${x[0]}</div><div style="font-size:32px;font-weight:700">${x[1]}</div></div>`).join('')}</div>`+
  tbl(['Admission ID','Name','Major','Documents','Status','Actions'],D.rows.map(a=>[esc(a.code),`${esc(a.name)}<div class="mu" style="font-size:13px">${esc(a.email)}${a.phone?' · '+esc(a.phone):''}</div>`,esc(a.major||'-'),a.docs.map(d=>`<a href="/api/documents/${d.id}" title="${esc(d.name)}" style="white-space:nowrap">${esc(d.label)}</a>`).join('<br>')||'-',tag(a.status)+(a.status=='revision'&&a.note?`<div class="mu" style="font-size:13px">${esc(a.note)}</div>`:''),acts(a.status=='review'?`<button class="b p s" onclick="verify(${a.id})">Verify</button><button class="b d s" onclick="revise(${a.id})">Request revision</button>`:'','Adm',a.id)]))}
 if(tab=='pay')h=tbl(['Invoice','Applicant','Amount','Method','Paid on','Status','Actions'],D.rows.map(p=>[esc(p.invoice_no),`${esc(p.name)}<div class="mu" style="font-size:13px">${esc(p.code)}</div>`,rp(p.amount),esc(p.method||'-'),esc(p.paid_at||'-'),tag(p.status),acts(p.status=='paid'?`<button class="b p s" onclick="pst(${p.id},'approved')">Approve</button><button class="b d s" onclick="pst(${p.id},'rejected')">Reject</button>`:'','Pay',p.id)]));
 if(tab=='enr')h=tbl(['Applicant','Class','Date','Status','Actions'],D.rows.map(e=>[esc(e.name),`${esc(e.course)}<div class="mu" style="font-size:13px">${esc(e.course_code)} · ${esc(e.day)} ${esc(e.start_time)}-${esc(e.end_time)}</div>`,esc(e.created_at.slice(0,10)),tag(e.status),acts(e.status=='pending'?`<button class="b p s" onclick="est(${e.id},'confirmed')">Verify</button><button class="b d s" onclick="est(${e.id},'rejected')">Reject</button>`:'','Enr',e.id)]));
 if(tab=='maj')h=`<div class="c g" style="align-items:flex-end"><div class="f1"><label for="mn">Major name</label><input id="mn" maxlength="100"></div><div class="f1"><label for="mf">Faculty</label><input id="mf" maxlength="100"></div><div style="width:120px"><label for="mq">Quota</label><input id="mq" type="number" min="0" value="40"></div><div style="width:160px"><label for="mfee">Fee (Rp)</label><input id="mfee" type="number" min="0" value="5000000"></div><button class="b p" onclick="addMaj()">Add major</button></div>`+
  tbl(['ID','Major','Faculty','Applicants / Quota','Fee','Actions'],D.rows.map(m=>[esc(m.code),esc(m.name),esc(m.faculty),m.used+' / '+m.quota,rp(m.fee),acts('','Maj',m.id)]));
 if(tab=='lec')h=`<div><button class="b p" onclick="addLec()">+ Add lecturer</button></div>`+
  tbl(['Code','Name','Specialization','Home major','Contact','Teaching','Actions'],D.rows.map(l=>[esc(l.code),esc(l.name),esc(l.specialization||'-'),esc(l.major||'-'),`${esc(l.email||'-')}${l.phone?`<div class="mu" style="font-size:13px">${esc(l.phone)}</div>`:''}`,`${l.classes} class(es)<div class="mu" style="font-size:13px">${l.credits} SKS</div>`,acts('','Lec',l.id)]));
 if(tab=='sch'){const rows=D.rows.filter(s=>!schMajor||s.major_id==schMajor);
  h=`<div class="g" style="align-items:flex-end;gap:12px"><div style="width:280px"><label for="schf">Filter by major</label><select id="schf" onchange="schMajor=this.value;draw()"><option value="">All majors</option>${D.majors.map(m=>`<option value="${m.id}" ${String(m.id)===String(schMajor)?'selected':''}>${esc(m.name)}</option>`).join('')}</select></div><button class="b p" onclick="addSch()">+ Add class</button></div>`+
  tbl(['Code','Course','Major','Lecturer','Day & time','Room','SKS','Students','Actions'],rows.map(s=>[esc(s.course_code),esc(s.course),esc(s.major),esc(s.lecturer),`${esc(s.day)} ${esc(s.start_time)}-${esc(s.end_time)}`,esc(s.room),s.credits,`${s.taken} / ${s.quota}`,acts('','Sch',s.id)]))}
 if(tab=='db'){const total=D.tables.reduce((n,x)=>n+(x.table=='sessions'?0:x.rows),0);
  const dl=(f,title,desc,primary)=>`<div class="row f1" style="align-items:flex-start;flex-direction:column"><div><b>${title}</b><div class="mu" style="font-size:13px">${desc}</div></div><a class="b ${primary?'p':''} s" style="text-decoration:none" href="/api/admin/database/export/${f}" download>Download</a></div>`;
  h=`<div class="c col"><h2>Download database</h2><div class="mu">Full export of every table: structure (CREATE TABLE) and all data (INSERT), like an export from phpMyAdmin or Supabase. Login sessions are left out.</div>
  <div class="g">${dl('mysql','SQL – MySQL / MariaDB','For phpMyAdmin / XAMPP: open phpMyAdmin, create a database, then use the Import tab.',true)}${dl('sqlite','SQL – SQLite','Plain SQL text in the app\'s own SQLite format. Opens in any text editor or DB Browser for SQLite.')}${dl('db','SQLite database file (.db)','The database file itself. Open it with DB Browser for SQLite or the VS Code "SQLite Viewer" extension.')}</div></div>`+
  `<div class="c col"><h2>Current contents</h2><div class="mu">Engine: ${esc(D.engine)} · ${total} rows · ${(D.size/1024).toFixed(0)} KB</div></div>`+
  tbl(['Table','Rows'],D.tables.map(x=>[`<code>${esc(x.table)}</code>`,x.table=='sessions'?`${x.rows} <span class="mu" style="font-size:13px">(not exported)</span>`:x.rows]))}
 layout('Admin',TABS,tab,tab=='db'?'Database':'Manage '+t,'Verify, approve and manage admission data.',h,`<span class="mu">${esc(U.name)}</span>`)}
function tbl(h,rows){return `<div class="c" style="overflow:auto"><table><thead><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')||`<tr><td colspan="${h.length}" class="mu">No data yet.</td></tr>`}</tbody></table></div>`}

const post=(url,body)=>api(url,{method:'POST',body});
const verify=act(async id=>{await post(`/admin/admissions/${id}/verify`);await load()});
const revise=act(async id=>{const note=prompt('Reason for revision:');if(note===null)return;await post(`/admin/admissions/${id}/revise`,{note});await load()});
const pst=act(async(id,status)=>{await post(`/admin/payments/${id}/status`,{status});await load()});
const est=act(async(id,status)=>{await post(`/admin/enrollments/${id}/status`,{status});await load()});
const addMaj=act(async()=>{const name=$('#mn').value.trim(),faculty=$('#mf').value.trim();if(!name||!faculty)return alert('Fill name and faculty.');
 await post('/admin/majors',{name,faculty,quota:Number($('#mq').value),fee:Number($('#mfee').value)});await load()});
const del=async(url,question)=>{if(!confirm(question))return;await api(url,{method:'DELETE'});await load()};
const put=(url,body)=>api(url,{method:'PUT',body});
const row=id=>D.rows.find(x=>x.id===id);
// Workflow buttons (if any) followed by Edit and Delete
const acts=(extra,kind,id)=>`<div class="acts">${extra}<button class="b s" onclick="edit${kind}(${id})">Edit</button><button class="b d s" onclick="del${kind}(${id})">Delete</button></div>`;
const STATUS=list=>list.map(s=>[s,s[0].toUpperCase()+s.slice(1)]);

// ----- Admissions
const editAdm=id=>{const a=row(id);
 formDialog('Edit admission '+a.code,[
  {name:'name',label:'Full name',value:a.name,max:100,required:true},
  {name:'email',label:'Email',type:'email',value:a.email,max:200,required:true},
  {name:'phone',label:'Phone',value:a.phone,max:20},
  {name:'address',label:'Address',value:a.address,max:300},
  {name:'major_id',label:'Major',type:'select',value:a.major_id??'',options:[['','- none -'],...D.majors.map(m=>[m.id,m.name])]},
  {name:'status',label:'Status',type:'select',value:a.status,options:STATUS(['draft','review','revision','valid']),hint:'Setting "valid" creates the invoice if there is none yet.'},
  {name:'note',label:'Revision note',type:'textarea',value:a.note,max:500}],
  async d=>{await put('/admin/admissions/'+id,d);await load()})};
const delAdm=act(async id=>{const a=row(id);await del('/admin/admissions/'+id,`Delete ${a.code} (${a.name})?\n\nThis permanently deletes the applicant's account, uploaded documents, invoice and class enrollments. It cannot be undone.`)});

// ----- Payments
const editPay=id=>{const p=row(id);
 formDialog('Edit invoice '+p.invoice_no,[
  {name:'amount',label:'Amount (Rp)',type:'number',value:p.amount,required:true},
  {name:'method',label:'Method',type:'select',value:p.method,options:[['','- not paid yet -'],...D.methods.map(m=>[m,m])]},
  {name:'paid_at',label:'Paid on',type:'date',value:p.paid_at||''},
  {name:'status',label:'Status',type:'select',value:p.status,options:STATUS(['pending','paid','approved','rejected'])}],
  async d=>{await put('/admin/payments/'+id,d);await load()})};
const delPay=act(async id=>{const p=row(id);await del('/admin/payments/'+id,`Delete invoice ${p.invoice_no} (${p.name})?\n\nThe application goes back to "review"; verifying it again creates a new invoice.`)});

// ----- Enrollments
const editEnr=id=>{const e=row(id),list=D.schedules.filter(s=>!e.major_id||s.major_id===e.major_id);
 formDialog('Edit enrollment of '+e.name,[
  {name:'schedule_id',label:'Class',type:'select',value:e.schedule_id,options:list.map(s=>[s.id,`${s.course_code} ${s.course} (${s.day} ${s.start_time}-${s.end_time}) · ${s.taken}/${s.quota}`])},
  {name:'status',label:'Status',type:'select',value:e.status,options:STATUS(['pending','confirmed','rejected'])}],
  async d=>{await put('/admin/enrollments/'+id,{schedule_id:Number(d.schedule_id),status:d.status});await load()})};
const delEnr=act(async id=>{const e=row(id);await del('/admin/enrollments/'+id,`Delete the enrollment of ${e.name} in ${e.course}? The seat becomes free again.`)});

// ----- Majors
const editMaj=id=>{const m=row(id);
 formDialog('Edit major '+m.code,[
  {name:'name',label:'Major name',value:m.name,max:100,required:true},
  {name:'faculty',label:'Faculty',value:m.faculty,max:100,required:true},
  {name:'quota',label:'Quota',type:'number',value:m.quota,required:true,hint:`${m.used} applicant(s) have chosen this major; the quota cannot be lower.`},
  {name:'fee',label:'Fee (Rp)',type:'number',value:m.fee,required:true,hint:'Applies to new invoices; existing invoices keep their amount.'}],
  async d=>{await put('/admin/majors/'+id,d);await load()})};
const delMaj=act(async id=>{const m=row(id);await del('/admin/majors/'+id,`Delete major ${m.name}?`)});

// ----- Lecturers
const lecFields=(l={})=>[
 {name:'name',label:'Full name',value:l.name,max:100,required:true},
 {name:'specialization',label:'Specialization',value:l.specialization,max:100},
 {name:'major_id',label:'Home major',type:'select',value:l.major_id??'',options:[['','- none -'],...D.majors.map(m=>[m.id,m.name])]},
 {name:'email',label:'Email',type:'email',value:l.email,max:200},
 {name:'phone',label:'Phone',value:l.phone,max:20}];
const addLec=()=>formDialog('Add lecturer',lecFields(),async d=>{await post('/admin/lecturers',d);await load()});
const editLec=id=>{const l=row(id);formDialog('Edit lecturer '+l.code,lecFields(l),async d=>{await put('/admin/lecturers/'+id,d);await load()})};
const delLec=act(async id=>{const l=row(id);await del('/admin/lecturers/'+id,`Delete lecturer ${l.name} (${l.code})?`)});

// ----- Schedules
const schFields=(s={})=>[
 {name:'course_code',label:'Course code',value:s.course_code,max:20,required:true,hint:'e.g. IT101. Several classes of the same course may share a code.'},
 {name:'course',label:'Course name',value:s.course,max:150,required:true},
 {name:'major_id',label:'Major',type:'select',value:s.major_id??schMajor??'',options:D.majors.map(m=>[m.id,m.name])},
 {name:'lecturer_id',label:'Lecturer',type:'select',value:s.lecturer_id,options:D.lecturers.map(l=>[l.id,`${l.name} (${l.code})`])},
 {name:'day',label:'Day',type:'select',value:s.day||'Mon',options:D.days.map(d=>[d,d])},
 {name:'start_time',label:'Start time',type:'time',value:s.start_time||'08:00'},
 {name:'end_time',label:'End time',type:'time',value:s.end_time||'10:30',hint:'The lecturer and the room must be free at this time.'},
 {name:'room',label:'Room',value:s.room,max:20,required:true},
 {name:'credits',label:'Credits (SKS)',type:'number',value:s.credits??3,required:true},
 {name:'quota',label:'Quota (seats)',type:'number',value:s.quota??30,required:true,hint:s.id?`${s.taken} student(s) enrolled; the quota cannot be lower.`:''}];
const schBody=d=>({...d,major_id:Number(d.major_id),lecturer_id:Number(d.lecturer_id)});
const addSch=()=>{if(!D.lecturers.length)return alert('Add a lecturer first.');formDialog('Add class',schFields(),async d=>{await post('/admin/schedules',schBody(d));await load()})};
const editSch=id=>{const s=row(id);formDialog(`Edit class ${s.course_code}`,schFields(s),async d=>{await put('/admin/schedules/'+id,schBody(d));await load()})};
const delSch=act(async id=>{const s=row(id);await del('/admin/schedules/'+id,`Delete class ${s.course_code} ${s.course} (${s.day} ${s.start_time})?`)});

act(async()=>{U=await guard('admin');if(U)await load()})();
