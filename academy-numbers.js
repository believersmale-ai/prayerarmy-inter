// Private human-readable references; never authenticate with these identifiers.
export const academyNumbersEnabled=()=>process.env.PAI_ACADEMY_NUMBERS_ENABLED==='true';
const defs={APP:{table:'academy_application_references',key:'application_id',value:'reference'},STU:{table:'academy_student_numbers',key:'account_id',value:'student_number'}};
// Caller owns a transaction and holds a lock on the corresponding application/account.
export async function allocateAcademyNumber(conn,kind,ownerId){
 if(!academyNumbersEnabled())return null;
 const d=defs[kind];if(!d)throw Error('Invalid Academy number kind');
 const [[{year}]]=await conn.execute('SELECT YEAR(UTC_TIMESTAMP()) AS year');
 // Serialize same-kind/year allocation before probing an absent mapping row.
 // Otherwise REPEATABLE READ gap locks can deadlock distinct concurrent owners.
 await conn.execute('INSERT INTO academy_number_counters(kind,issue_year,next_number) VALUES (?,?,1) ON DUPLICATE KEY UPDATE next_number=next_number',[kind,year]);
 const [[{seq}]]=await conn.execute('SELECT CAST(next_number AS CHAR) AS seq FROM academy_number_counters WHERE kind=? AND issue_year=? FOR UPDATE',[kind,year]);
 const [old]=await conn.execute(`SELECT ${d.value} AS code FROM ${d.table} WHERE ${d.key}=? FOR UPDATE`,[ownerId]);
 if(old.length)return old[0].code;
 const code=`PAI-${kind}-${year}-${String(seq).padStart(4,'0')}`;
 await conn.execute('UPDATE academy_number_counters SET next_number=next_number+1 WHERE kind=? AND issue_year=?',[kind,year]);
 await conn.execute(`INSERT INTO ${d.table}(${d.key},${d.value}) VALUES (?,?)`,[ownerId,code]);
 return code;
}
export async function studentNumber(db,id){if(!academyNumbersEnabled())return null;const [rows]=await db.execute('SELECT student_number FROM academy_student_numbers WHERE account_id=?',[id]);return rows[0]?.student_number??null;}
