# NEXUS ENGINE

خادم واحد يخدم كل ما يحتاجه موقع NEXUS ONE ليعمل فيه الحاسوب الافتراضي:

1. `wss://<host>/engine/<SECRET>` — بروتوكول سطح المكتب الذي يتوقعه الموقع.
2. `wss://<host>/websockify/<SECRET>` — جسر RFB بين noVNC وx11vnc.
3. `https://<host>/vnc/vnc.html?...` — صفحة noVNC التي تُعرض داخل إطار الموقع.
4. `https://<host>/tool/<name>` — أدوات الحاسوب للمساعد (تتطلب الترويسة `x-nexus-token`).

كل شيء على منفذ واحد (`PORT`, الافتراضي 7860) لأن منصات الاستضافة المجانية تعطي منفذاً عاماً واحداً.

## بروتوكول سطح المكتب (مطابق لما يقرأه الموقع)

الموقع يقرأ من خادمه `virtualComputer.wsUrl` ثم يفتح WebSocket ويرسل:

```json
{"type":"hello","protocol":1,"capabilities":["display","pointer","keyboard","clipboard"]}
```

الخادم يرد:

```json
{"type":"ready","desktop":"nexus-desktop","vncUrl":"https://<host>/vnc/vnc.html?autoconnect=1&...&path=websockify/<SECRET>&password=<VNC_PASSWORD>"}
```

ثم يرسل الموقع أوامر:

```json
{"type":"command","action":"restart"}
{"type":"command","action":"stop"}
```

ويرد الخادم بـ`ready` بعد إعادة التشغيل، أو `closed` عند الإيقاف، و`error` مع `reason` عند أي رفض.
كما يرسل الخادم كل خمس ثوانٍ `{"type":"state","state":{"desktop":"...","window":"..."}}`.

## الأدوات

| المسار | الطريقة | المعامل | ما يفعله |
|---|---|---|---|
| `/health` | GET | — | حالة العرض وVNC والأدوات |
| `/tool/screenshot` | POST | — | لقطة شاشة، ترجع الحجم وبصمة sha256 |
| `/tool/shot` | GET | — | ملف اللقطة PNG نفسه |
| `/tool/click` | POST | `{"x":100,"y":200}` | نقر بالماوس |
| `/tool/type` | POST | `{"text":"..."}` | كتابة بأحداث لوحة مفاتيح حقيقية |
| `/tool/key` | POST | `{"key":"Return"}` | ضغط مفتاح |
| `/tool/focus` | POST | `{"title":"bash"}` | تنشيط نافذة بالاسم |
| `/tool/window` | GET | — | عنوان النافذة النشطة |
| `/tool/exec` | POST | `{"cmd":"ls -la"}` | تنفيذ أمر شل وقراءة الخرج |
| `/tool/browser` | POST | `{"url":"https://..."}` | فتح صفحة وقراءة عنوانها ونصها |

كل مسارات `/tool/*` ترفض أي طلب بلا ترويسة `x-nexus-token` مطابقة لـ`NEXUS_ENGINE_TOKEN` (401).

## التشغيل

```bash
NEXUS_ENGINE_TOKEN=<سر> VNC_PASSWORD=<سر> PORT=7860 node server.mjs
```

أو بالصورة الكاملة:

```bash
docker build -t nexus-engine .
docker run -p 7860:7860 -e NEXUS_ENGINE_TOKEN=<سر> -e VNC_PASSWORD=<سر> nexus-engine
```

## ما يحتاجه موقع NEXUS ONE

قيمة واحدة في إعدادات مساحة العمل عندك:

```
virtualComputer.wsUrl = wss://<host>/engine/<SECRET>
virtualComputer.hasControl = true
```

## ما تحقق فعلياً (10 ديسمبر 2026)

1. `hello` ثم `ready` مع `desktop` و`vncUrl` صحيحين.
2. جسر RFB ردّ `RFB 003.008` أي أن noVNC يستطيع الاتصال.
3. رمز خاطئ على `/engine` رُفض بـ401.
4. `/tool/*` بلا رمز ردّ `UNAUTHORIZED`.
5. الكتابة والمفتاح عبر الخادم أنشآ الملف `/tmp/engine_proof.txt` بمحتوى `ENGINE_PATH_OK`، وتحققت منه خارج المساعد.
