# بوابة عملاء يونِت

موقع خاص بترسل رابطه للعميل. العميل بيختار الباقة والإضافات، وبيرفع ملف الهوية و3 تصاميم مرجعية، وبيوافق على الشروط. الطلب بيوصلك على صفحة الإدارة.

- صفحة العميل: `/`
- صفحة الإدارة: `/8880` (محمية بكلمة سر)

## التشغيل على جهازك

1. انسخ `.env.example` باسم `.env`، وحط كلمة سر قوية في `ADMIN_PASSWORD` ونص عشوائي طويل في `SESSION_SECRET`.
2. شغّل:
   ```
   npm install
   npm start
   ```
3. افتح `http://localhost:3000` للنموذج و`http://localhost:3000/8880` للإدارة.

## النشر على الإنترنت (Render + Supabase، مجاناً)

1. في Supabase: مشروع جديد، ثم SQL Editor والصق محتوى `supabase.sql` واضغط Run.
2. من Project Settings > API خذ `Project URL` و `secret key` (أو `service_role`).
3. ارفع المجلد على GitHub (بدون `node_modules` و`.env` و`data`).
4. في Render: New > Blueprint واختر الريبو (يقرأ `render.yaml`)، واكتب `ADMIN_PASSWORD` و`SUPABASE_URL` و`SUPABASE_KEY`.
5. لما تكون `SUPABASE_URL` و`SUPABASE_KEY` موجودين، الطلبات والملفات بتنحفظ على Supabase وما بتضيع.

## تعديل الأسعار والإضافات

كل الباقات والإضافات بملف `packages.js`. أي تعديل فيه بيظهر بالنموذج وبصفحة الإدارة.

## النسخ الاحتياطي

على جهازك: كل البيانات بمجلد `data`. على Supabase: جدول `clients` ومخزن `uploads`.
