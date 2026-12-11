# تغليف التطبيق لويندوز (Windows .exe) وأندرويد (Android APK)

يدعم التطبيق الآن اكتشاف بيئة التشغيل تلقائياً واختيار مسار تسجيل الدخول الأنسب للسحابة (Firebase + Google Drive):

| البيئة | آلية تسجيل الدخول بـ Google | الطرق البديلة |
|---|---|---|
| **متصفح الويب (PWA)** | نافذة منبثقة (Popup) أو إعادة توجيه (Redirect) | البريد الإلكتروني وكلمة المرور |
| **ويندوز (Electron / Tauri)** | فتح متصفح النظام الافتراضي + استقبال الرد على `http://127.0.0.1:<port>/oauth/callback` باستخدام **PKCE** | البريد الإلكتروني وكلمة المرور |
| **أندرويد (Capacitor APK)** | فحص خدمات **Google Play**: إذا توفرت يستخدم الدخول الأصلي المباشر، وإذا لم تتوفر يتحول تلقائياً لـ **Chrome Custom Tabs** + رابط العودة | البريد الإلكتروني وكلمة المرور |

---

## 1) بناء نسخة ويندوز (Windows `.exe`) عبر Electron

1. من مجلد المشروع الرئيسي، ابنِ نسخة الويب:
   ```bash
   npm install
   npm run build
   ```
2. انتقل إلى مجلد غلاف ويندوز وثبّت حزم Electron:
   ```bash
   cd platforms/windows-electron
   npm install
   npm run build:win
   ```
3. ستجد ملف التثبيت والنسخة المحمولة في مجلد `release-win/`.
4. **إعداد Google OAuth لويندوز:**
   - في Google Cloud Console أنشئ معرّف عميل من نوع **Desktop app** (يدعم إعادة التوجيه على `http://127.0.0.1` بأي منفذ تلقائي).
   - أدخل هذا الـ Client ID في **الإعدادات -> إعدادات OAuth لنسخة ويندوز** أو عبر متغير `VITE_GOOGLE_DESKTOP_CLIENT_ID` قبل `npm run build`.
   - إذا تطلب نوع العميل في Google تمرير `client_secret` عند تبديل الرمز، ضع المتغير `GOOGLE_DESKTOP_CLIENT_SECRET` في بيئة تشغيل Electron الرئيسية (`main.cjs`).

---

## 2) بناء نسخة أندرويد (Android `.apk`) عبر Capacitor

1. ابنِ نسخة الويب وزامن أندرويد من المجلد الرئيسي:
   ```bash
   npm run build
   npx cap sync android
   ```
   (تم تجهيز مجلد `android/` وتضمين `RepairShopAuthPlugin.kt` مع دعم `FLAG_SECURE` و`UserRecoverableAuthException` وأيقونات التشغيل، وتسجيله في `MainActivity.kt`).
2. فلتر العودة للأجهزة **بدون خدمات Google Play** (مثل هواوي) مضبوط في `android/app/src/main/AndroidManifest.xml`:
   ```xml
   <intent-filter>
     <action android:name="android.intent.action.VIEW" />
     <category android:name="android.intent.category.DEFAULT" />
     <category android:name="android.intent.category.BROWSABLE" />
     <data android:scheme="com.repairshop.app" android:path="/oauth/callback" />
   </intent-filter>
   ```
3. **إعداد Google OAuth للأندرويد (Google Cloud Console):**
   - في شاشة **Create OAuth client ID -> Android**:
     - **Package name:** `com.repairshop.app`
     - **SHA-1 certificate fingerprint:** استخرجه من مفتاح التوقيع (`keytool -list -v -keystore ...` أو `./gradlew signingReport`) وأضف نفس البصمة أيضاً في **Firebase Console -> Project Settings -> Android app** لتعمل خدمات Google Play مباشرة.
   - للأجهزة **بدون خدمات Google Play** (مثل هواوي): فعّل خيار **Enable custom URI scheme** في نفس عميل Android أو أدخل Client ID في إعدادات التطبيق، مع التحقق من وجود `<data android:scheme="com.repairshop.app" android:path="/oauth/callback" />` في `AndroidManifest.xml`.
4. لبناء ملف `.apk`:
   - عبر سطر الأوامر (يحتاج Android SDK + JDK 17+):
     `cd android && ./gradlew assembleDebug` (أو `assembleRelease` بعد إعداد التوقيع).
   - أو افتح Android Studio مباشرة عبر `npx cap open android` ثم اختر **Build -> Build APK(s)**.

---

## 3) تفعيل الدخول بالبريد وكلمة المرور في Firebase Console

لكي يعمل خيار **البريد وكلمة المرور** كطريقة بديلة شاملة على جميع الأجهزة:
1. افتح Firebase Console للمشروع -> **Authentication** -> **Sign-in method**.
2. فعّل **Email/Password**.
3. يتطلب النظام تأكيد البريد الإلكتروني (`email_verified == true`) لحماية بيانات الورشة في Firestore، وتظهر للمستخدم رسالة واضحة لإرسال وتأكيد الرابط.
