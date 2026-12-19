# Private Academy PDF materials

1. Verify the course/enrollment tables already exist. In a staging database,
   apply the additive `024_academy_private_materials.sql` migration.
2. Enable `PAI_ACADEMY_MATERIAL_UPLOADS_ENABLED=true` after application testing.
   The existing resources and appropriate staff/learner switches must also be
   on. The new routes are closed by default or when their schema is unavailable.
3. In Academy Management → Study materials → Course PDF downloads, choose a
   course, enter a title and optional description, and save one PDF up to 4 MB.
   Review the download, then publish it. It remains invisible until the course
   and PDF are both published and the learner is enrolled. Staff can unpublish
   it immediately, or explicitly remove an unpublished PDF.
4. In the learner workspace, open an enrolled course. Its published PDF files
   appear beneath Study materials, separate from text resources and lesson import.

Only named Academy administrators upload and publish. PDF bytes live in the
private database, never in the public media store. Downloads recheck the course,
publication status and current account enrollment and are sent as no-store
attachments. Archive/withdraw course access to revoke download rights. Files
already downloaded cannot be recalled. Scope publications to material the
church has rights to distribute. This checks PDF structure and size, not for
malware; staff should review files from trusted sources. No audio/video upload
or bulk import is added, and the existing PDF-to-editable-lesson workflow is
unchanged. Back up the intended DB and confirm database packet sizing exceeds
4 MB before production activation.
