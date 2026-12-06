# Videohub ⇄ Home Assistant

جسر (bridge) بين راوتر Blackmagic Videohub و Home Assistant عبر MQTT.

- كل **مخرج** يظهر في HA ككيان `select` (قائمة منسدلة بأسماء المداخل).
- الحالة **تُقرأ من الراوتر نفسه**: إذا غيّر أحد التوجيه من لوحة أو من Videohub Control، تتحدث القائمة تلقائياً.
- الأسماء تُؤخذ من INPUT LABELS و OUTPUT LABELS في الراوتر.
- لا يوجد كشف فقدان إشارة: الراوتر لا يرسله عبر هذا البروتوكول.

## المتطلبات
- Python 3.9+ وحزمة `paho-mqtt`
- وسيط MQTT (في HA: إضافة **Mosquitto broker** + تكامل MQTT)
- جهاز على نفس شبكة الراوتر يبقى شغّالاً (لابتوب، Raspberry، أو نفس جهاز HA)

## التشغيل
```
pip install -r requirements.txt
python videohub_bridge.py --videohub 192.168.0.239 --mqtt-host <IP أو اسم HA> --mqtt-user <user> --mqtt-password <pass>
```
أو بمتغيرات البيئة: `VIDEOHUB_HOST`, `MQTT_HOST`, `MQTT_PORT`, `MQTT_USER`, `MQTT_PASSWORD`.

لإظهار مخارج محددة فقط (ترقيم من 1): `--outputs "1-8,12"`.

بعد التشغيل تظهر الكيانات تلقائياً تحت جهاز "Blackmagic Videohub 40x40 12G".

## التحكم من الأتمتة / السكربتات
```yaml
script:
  lobby_to_cam3:
    sequence:
      - action: select.select_option
        target:
          entity_id: select.blackmagic_videohub_40x40_12g_out_01_lobby_tv   # عدّله حسب اسم الكيان عندك
        data:
          option: "03 - Cam 3"    # الصيغة: "<رقم المدخل> - <اسمه>"
```

أو مباشرة عبر MQTT (الترقيم من 1):
```yaml
- action: mqtt.publish
  data:
    topic: videohub/route/set
    payload: '{"output": 1, "input": 3}'
```

## مواضيع MQTT
| موضوع | الوظيفة |
|---|---|
| `videohub/status` | `online` / `offline` (يشمل انقطاع الاتصال بالراوتر) |
| `videohub/out/<N>/state` | المدخل الحالي للمخرج N |
| `videohub/out/<N>/set` | تغيير التوجيه (`"03 - Cam 3"` أو `3`) |
| `videohub/route/set` | JSON: `{"output": N, "input": M}` |

## اختبار بدون راوتر
`python test_bridge.py` (راوتر ووسيط MQTT وهميّان).

## ملاحظات
- الراوتر **لا يملك تسجيل دخول**: لا تعرّض المنفذ 9990 للإنترنت.
- إذا غيّرت أسماء المداخل بالراوتر، تتحدث القوائم تلقائياً.
- إذا فعّلت Take Mode على الراوتر، قد يحتاج التوجيه تأكيداً حسب إعداداتك.

## تشغيل تلقائي على ويندوز
1. انسخ `windows\config.example.bat` إلى `windows\config.bat` وعدّل القيم (IP، كلمة سر MQTT، المخارج).
2. افتح PowerShell داخل مجلد `videohub-ha\windows` وشغّل:
   `powershell -ExecutionPolicy Bypass -File install_task.ps1`
3. السجل: `windows\videohub-bridge.log`.
4. للإزالة: `Unregister-ScheduledTask -TaskName VideohubBridge -Confirm:$false`

لمنع النوم على الكهرباء وعند إغلاق الغطاء (cmd كمسؤول):
```
powercfg /change standby-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

## لوحة XY (مصفوفة التوجيه)
بطاقة Lovelace مخصصة: `dashboard/videohub-xy-card.js`.

**التركيب:**
1. انسخ الملف إلى `/config/www/videohub-xy-card.js` في HA (بإضافة Samba share أو File editor). إذا لم يكن مجلد `www` موجوداً أنشئه وأعد تشغيل HA مرة واحدة.
2. **Settings ← Dashboards ← ⋮ (أعلى اليمين) ← Resources ← Add resource**: الرابط `/local/videohub-xy-card.js` والنوع **JavaScript module**.
3. افتح لوحة التحكم ← تعديل ← **Add card ← Manual** والصق:
```yaml
type: custom:videohub-xy-card
title: Videohub 40x40 12G
take_mode: true
protected: [1, 2, 3, 4, 40]
protected_names: [FINAL, IPTV]
```
**الاستخدام:** اضغط نقطة التقاطع لتجهيز التوجيه (برتقالي) ثم **TAKE**. وضع **AUTO** يوجّه فوراً. المخارج المحمية (🔒) تحتاج **UNLOCK** وتأكيداً قبل التنفيذ، وتُقفل تلقائياً بعد 60 ثانية. خانة **Filter** تفلتر بالاسم.

خيارات إضافية: `outputs: [..]` و`inputs: [..]` لعرض أرقام محددة فقط، و`height`, `cell`, `label_width`, `header_height` للأبعاد.

## لوحة بأزرار (مثل Videohub Smart Control Pro)
نفس ملف `dashboard/videohub-xy-card.js` فيه بطاقة ثانية: `custom:videohub-panel-card`.
```yaml
type: custom:videohub-panel-card
title: Videohub Panel
take_mode: true
protected: [1, 2, 3, 4, 40]
protected_names: [FINAL, IPTV]
```
اختر **المخرج (DESTINATION)** من الصف العلوي، ثم **المصدر (SOURCE)** من الصف السفلي، ثم **TAKE**. شاشة LCD تعرض المخرج والمصدر الحالي (أو المعلّق)، وأزرار ◀ ▶ (وعجلة الماوس فوق الشاشة) تتنقل بين المصادر. نفس الحماية (UNLOCK + تأكيد) وأزرار التكبير A-/A+.

### معاينة كاميرا مصغّرة داخل اللوحة
أضف للبطاقة `custom:videohub-panel-card`:
```yaml
preview: camera.89_108_183_20   # كيان الكاميرا
preview_width: 200              # العرض بالبكسل (الافتراضي 200)
```
تظهر صورة صغيرة داخل شريط LCD بدون أن تأخذ مساحة من الأزرار. اختياري: `preview_view: auto`, `preview_aspect: "16:9"`.

### قفل/فك قفل المخارج من اللوحة
في بطاقة اللوحة اضغط **SET LOCKS** ثم اضغط أي مخرج لقفله أو فك قفله (🔒)، ثم **DONE LOCKS**. يُحفظ بالمتصفح ويتغلب على `protected` من الإعدادات.

## مراقبة فقدان الإشارة (ستريمات)
`monitor/stream_monitor.py` يفحص كل ستريم بـ ffmpeg ويعطي: `ok` / `black` / `frozen` / `no_signal`، وينشئ في HA لكل ستريم حساس مشكلة + حساس حالة.
1. ثبّت ffmpeg على اللابتوب (وتأكد أن `ffmpeg -version` يعمل بـ cmd).
2. انسخ `monitor\streams.example.json` إلى `monitor\streams.json` وعدّل الأسماء والروابط.
3. شغّل `windows\install_monitor_task.ps1` (نفس إعدادات `config.bat`).
4. إشعار على الموبايل (استبدل `notify.mobile_app_xxx` وأسماء الكيانات):
```yaml
alias: Stream signal lost
trigger:
  - platform: state
    entity_id: [binary_sensor.stream_monitor_feed_2_signal_problem]
    to: "on"
    for: "00:00:10"
action:
  - action: notify.mobile_app_xxx
    data:
      title: "Signal problem"
      message: "{{ trigger.to_state.name }}"
```

## ATEM (سويتشر Blackmagic) ⇄ Home Assistant
`atem/atem_bridge.py` نفس فكرة جسر الراوتر. بيعمل كيانات تلقائياً: **Program** و**Preview** لكل M/E (قوائم بأسماء المصادر)، أزرار **CUT** و**AUTO**، وكل DSK: **On Air** و**AUTO** وباصّين **Fill** و**Key** لاختيار المصدر، وزر لكل **Macro** مستخدم. الحالة بتتحدث من الجهاز (تغيير من لوحة الـ ATEM بينعكس بـ HA).
1. `pip install -r atem\requirements.txt`
2. في `windows\config.bat` أضف السطر: `set ATEM_HOST=<IP الـ ATEM>`
3. تشغيل يدوي: `windows\run_atem.bat`. تلقائي عند الدخول: `powershell -ExecutionPolicy Bypass -File install_atem_task.ps1`
4. السجل: `windows\atem-bridge.log`. اختبار بدون جهاز: `python atem\test_atem.py`

**الجسر يبدأ للقراءة فقط** (ما يرسل أي أمر للـ ATEM). لتفعيل التحكم ضع `set ATEM_ALLOW_CONTROL=1` في `config.bat` وأعد تشغيله. وفي البطاقة `hot_punch` مطفأ افتراضياً.

لم يُختبر على جهاز ATEM حقيقي (الاختبار على جهاز وهمي). ميكسر الصوت وSuper Source غير مضافين بعد.

### لوحة ATEM (مثل ATEM Software Control)
ملف `dashboard/atem-panel-card.js`: صفوف **PROGRAM** (أحمر) و**PREVIEW** (أخضر)، **CUT/AUTO**، **DSK On Air/AUTO**، **Macros**، وكتلة منفصلة لكل M/E (صفّا Program وPreview وCUT/AUTO لكل واحد). ركّبه مثل بطاقة الروتر (File editor ← `www/atem-panel-card.js` + Resource `/local/atem-panel-card.js?v=1`):
```yaml
type: custom:atem-panel-card
title: ATEM 2 M/E
hot_punch: true     # الضغط على مصدر في PROGRAM يقطع مباشرة
```
غير مضاف بعد: الـ T-bar/نوع الانتقال، الصوت، Super Source.

في اللوحة: كل DSK له باصّا FILL وKEY. تغيير مصدر DSK وهو **ON AIR** ممنوع إلا مع `hot_punch: true` (حماية من تغيير الهواء بالغلط).

### ترتيب اللوحات
- لوحة ATEM: افتراضياً M/E 2 فوق M/E 1، وكل DSK فوق الـ M/E الذي يحمل نفس رقمه. `dsk_layout: top` يضع كل الـ DSK في الأعلى، و`reverse_me: false` يعيد M/E 1 للأعلى.
- لوحة الروتر: صف **SOURCES** فوق صف **DESTINATIONS** افتراضياً. `sources_first: false` يعيد الترتيب القديم.

### مصادر EXT الآتية من الروتر (لوحة ATEM)
مدخلات الـ ATEM التي يغذّيها الروتر (EXT 1/2/3...) تُربط برقم مخرج الروتر الذي يغذّيها:
```yaml
type: custom:atem-panel-card
title: ATEM 2 M/E
externals:
  EXT 1: 1      # اسم المصدر في الـ ATEM : رقم مخرج الروتر
  EXT 2: 25
  EXT 3: 10
```
الضغط على EXT على صف **PREVIEW** يفتح قائمة بكل مصادر الروتر. اختيار مصدر يوجّهه على مخرج الروتر ويضع EXT على الـ Preview، ثم CUT/AUTO للـ Program. إذا كان EXT على الهواء يطلب تأكيداً. زر KEEP CURRENT يضعه على الـ Preview بدون تغيير الروتر. الاسم الصغير تحت زر EXT هو المصدر الحالي من الروتر.

### لوحة الـ Keyers فوق كل M/E (ATEM)
فوق كل M/E صف أزرار صغيرة: `KEY 1..4` (الـ upstream keyers الخاصة بهذا الـ M/E) و`DSK 1` `DSK 2`. الضغط على زر يعرض تحته باصّي **FILL** و**KEY** لهذا الـ keyer، ومعهما **ON AIR** (و**AUTO** للـ DSK). الزر الأحمر = الـ keyer على الهواء. تغيير مصدر keyer على الهواء يحتاج `hot_punch: true`. الجسر `build 9` يقرأ الـ upstream keyers (4 لكل M/E، أو `ATEM_KEYERS=N` لتغيير العدد).
