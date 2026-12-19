import multer from 'multer';
import {check,required,optional,route} from './node-common.js';

const maxBytes=4*1024*1024, maxPerCourse=30;
const upload=multer({storage:multer.memoryStorage(),limits:{
  fileSize:maxBytes,files:1,fields:2,fieldSize:2048,parts:4,fieldNameSize:40,
}}).single('file');
const id=value=>{
  const v=String(value??'');
  check(/^[1-9][0-9]{0,18}$/.test(v),400,'Invalid course or material ID');
  return v;
};
const enabled=()=>check(
  process.env.PAI_ACADEMY_RESOURCES_ENABLED==='true'&&process.env.PAI_ACADEMY_MATERIAL_UPLOADS_ENABLED==='true',
  404,'PDF materials unavailable',
);
const requireNamedStaff=(req,_res,next)=>{
  enabled();
  check(req.staff?.via==='account'&&req.staff?.user_id&&req.staff?.permissions?.includes('security'),
    403,'A named Academy administrator account is required');
  next();
};
const safeMaterial=row=>({...row,id:String(row.id),byte_size:Number(row.byte_size),published:Boolean(row.published)});
const PDF_TYPE='application/pdf';

export function looksLikePrivatePdf(buffer){
  return Buffer.isBuffer(buffer)&&buffer.length>=30&&buffer.length<=maxBytes
    && /^%PDF-(?:1\.[0-7]|2\.0)(?:\r?\n|\r)/.test(buffer.subarray(0,12).toString('latin1'))
    && /%%EOF[\r\n \t]*$/.test(buffer.subarray(-64).toString('latin1'));
}

function receivePdf(req,res,next){
  upload(req,res,error=>{
    if(!error)return next();
    if(error instanceof multer.MulterError){
      return res.status(error.code==='LIMIT_FILE_SIZE'?413:400)
        .json({error:error.code==='LIMIT_FILE_SIZE'?'Choose a PDF no larger than 4 MB.':'Upload one PDF and its material details.'});
    }
    res.status(400).json({error:'Unable to read this PDF upload.'});
  });
}

const METADATA='id,title,description,byte_size,published,created_at';
const attachment=(res,row,materialId)=>{
  check(Buffer.isBuffer(row.pdf)&&row.pdf.length===Number(row.byte_size),503,'Material unavailable');
  res.set({
    'Cache-Control':'private, no-store',
    'Content-Type':PDF_TYPE,
    'Content-Disposition':'attachment; filename="academy-material-'+materialId+'.pdf"',
    'Content-Length':String(row.pdf.length),
    'Cross-Origin-Resource-Policy':'same-origin',
    'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"sandbox; default-src 'none'",
  }).end(row.pdf);
};

/** Mounted only after protected, named, same-origin Academy management middleware. */
export function mountAcademyStaffMaterials(router,db){
  const guard=route(requireNamedStaff);
  router.get('/material-files/availability',guard,(_req,res)=>res.json({available:true}));
  router.get('/courses/:id/material-files',guard,route(async(req,res)=>{
    const courseId=id(req.params.id);
    const [rows]=await db.execute('SELECT '+METADATA+' FROM academy_private_materials WHERE course_id=? ORDER BY id DESC LIMIT 30',[courseId]);
    res.json({materials:rows.map(safeMaterial)});
  }));
  router.post('/courses/:id/material-files',guard,receivePdf,route(async(req,res)=>{
    const courseId=id(req.params.id),title=required(req.body?.title,200,'Material title'),description=optional(req.body?.description,500);
    check(req.file?.mimetype===PDF_TYPE&&looksLikePrivatePdf(req.file?.buffer),400,'Choose a valid PDF document.');
    const connection=await db.getConnection();
    try {
      await connection.beginTransaction();
      const [courses]=await connection.execute('SELECT id FROM academy_courses WHERE id=? FOR UPDATE',[courseId]);
      check(courses.length===1,404,'Course not found');
      const [existing]=await connection.execute('SELECT COUNT(*) AS n FROM academy_private_materials WHERE course_id=?',[courseId]);
      check(Number(existing[0].n)<maxPerCourse,409,'This course already has 30 PDFs. Remove an unused draft before uploading.');
      const [created]=await connection.execute(
        'INSERT INTO academy_private_materials(course_id,title,description,byte_size,pdf,uploaded_by) VALUES (?,?,?,?,?,?)',
        [courseId,title,description||null,req.file.buffer.length,req.file.buffer,String(req.staff.user_id)],
      );
      await connection.commit();
      res.status(201).json({id:String(created.insertId),published:false});
    } catch(error) {
      await connection.rollback().catch(()=>{});
      throw error;
    } finally { connection.release(); }
  }));
  router.post('/material-files/:id/publish',guard,route(async(req,res)=>{
    const materialId=id(req.params.id);
    check(typeof req.body?.published==='boolean',400,'Choose publish or unpublish.');
    const [changed]=await db.execute('UPDATE academy_private_materials SET published=? WHERE id=?',[req.body.published?1:0,materialId]);
    check(changed.affectedRows===1,404,'Material unavailable');
    res.json({published:req.body.published});
  }));
  router.delete('/material-files/:id',guard,route(async(req,res)=>{
    const materialId=id(req.params.id);
    const [changed]=await db.execute('DELETE FROM academy_private_materials WHERE id=? AND published=0',[materialId]);
    check(changed.affectedRows===1,409,'Only unpublished PDFs can be removed');
    res.status(204).end();
  }));
  router.get('/material-files/:id/download',guard,route(async(req,res)=>{
    const materialId=id(req.params.id);
    const [rows]=await db.execute('SELECT byte_size,pdf FROM academy_private_materials WHERE id=? LIMIT 1',[materialId]);
    check(rows.length===1,404,'Material unavailable');
    attachment(res,rows[0],materialId);
  }));
}

const enrollment="c.status='published' AND e.account_id=? AND e.status IN ('active','completed')";

/** Mounted after Academy's existing authenticated student/member middleware. */
export function mountAcademyStudentMaterials(router,db){
  router.get('/courses/:id/material-files',route(async(req,res)=>{
    enabled();
    const courseId=id(req.params.id);
    const [rows]=await db.execute(
      'SELECT m.id,m.title,m.description,m.byte_size,m.published,m.created_at FROM academy_enrollments e '+
      'JOIN academy_courses c ON c.id=e.course_id LEFT JOIN academy_private_materials m ON m.course_id=c.id AND m.published=1 '+
      'WHERE e.course_id=? AND '+enrollment+' ORDER BY m.id DESC LIMIT 30',
      [courseId,req.publicAccount.id],
    );
    check(rows.length>0,403,'Enrollment required');
    res.json({materials:rows.filter(row=>row.id!==null).map(safeMaterial)});
  }));
  router.get('/courses/:id/material-files/:materialId/download',route(async(req,res)=>{
    enabled();
    const courseId=id(req.params.id), materialId=id(req.params.materialId);
    const [rows]=await db.execute(
      'SELECT m.byte_size,m.pdf FROM academy_private_materials m JOIN academy_courses c ON c.id=m.course_id '+
      'JOIN academy_enrollments e ON e.course_id=c.id WHERE m.id=? AND m.course_id=? AND m.published=1 AND '+enrollment+' LIMIT 1',
      [materialId,courseId,req.publicAccount.id],
    );
    check(rows.length===1,404,'Material unavailable');
    attachment(res,rows[0],materialId);
  }));
}
