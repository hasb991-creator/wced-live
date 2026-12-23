# موقع بث مباشر مجاني 100% (بدون VPS — عبر GitHub Pages)

هذا المجلد يعمل بشكل مجاني بالكامل على **GitHub Pages** أو **Cloudflare Pages** بدون أي سيرفر VPS أو استضافة مدفوعة.

## طريقة الرفع على GitHub Pages وربط الدومين
1. أنشئ مستودعاً (Repository) جديداً في [GitHub](https://github.com/new) (مثلاً باسم `sports-live`).
2. ارفع جميع الملفات والمجلدات الموجودة داخل `onlive-sports-frontend` إلى المستودع (بما فيها `index.html` و `data/site-data.json` و `editor.html` ومجلد `assets`).
3. من إعدادات المستودع: **Settings** -> **Pages** -> تحت **Build and deployment** اختر:
   - Source: `Deploy from a branch`
   - Branch: `main` / `/ (root)` ثم **Save**.
4. في نفس صفحة **Pages**، تحت **Custom domain** اكتب دومينك (مثلاً `yourdomain.com`) ثم **Save**، وبعدها فعّل **Enforce HTTPS**.
5. من لوحة الدومين (DNS)، أضف سجلات **A Record** تشير إلى عناوين GitHub Pages الرسمية:
   - `185.199.108.153`
   - `185.199.109.153`
   - `185.199.110.153`
   - `185.199.111.153`
   وسجل **CNAME** للاسم `www` يشير إلى `USERNAME.github.io`.

## إدارة المباريات وسيرفرات البث (بدون VPS)
افتح صفحة المحرر المدمجة: `https://yourdomain.com/editor.html`
- أضف المباريات، غيّر النتائج والحالة، وأضف سيرفرات البث (`.m3u8` أو `iframe`).
- للحفظ بضغطة زر مباشرة على GitHub: ضع اسم المستودع و Personal Access Token في تبويب **إعدادات النشر (GitHub)** (يُحفظ في متصفحك فقط)، ثم اضغط **نشر التعديلات على GitHub**.
- أو اضغط **تنزيل site-data.json** واستبدل الملف `data/site-data.json` في مستودعك.
