STARDRIFT 2.0 — التشغيل المحلي

Windows: شغّل start-local.cmd. عند وجود Python سيبدأ خادم localhost حتى تعمل PWA وService Worker محليًا.
بدون Python: يفتح index.html مباشرة للعب فقط؛ ميزات التثبيت وService Worker لا تعمل عبر file://.

للعمل دون إنترنت على GitHub Pages: افتح الموقع عبر HTTPS مرة واحدة مع اتصال، وانتظر اكتمال التخزين المؤقت، ثم جرّب قطع الاتصال.

لا تحذف مجلدات js أو vendor أو icons، ولا تنقل index.html من جذر المشروع.
