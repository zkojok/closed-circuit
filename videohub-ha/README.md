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
