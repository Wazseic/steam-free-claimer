# Steam Ücretsiz Oyun Otomatik Toplayıcı

**Steam Ücretsiz Oyun Otomatik Toplayıcı**, Steam mağazasında geçici süreliğine %100 indirime girmiş ücretsiz oyunları tarayan, kütüphanenizde zaten bulunan oyunları otomatik olarak eleyen ve seçtiğiniz veya yeni tespit edilen oyunları tek tıkla ya da tam otomatik olarak hesabınıza ekleyen çapraz platform bir çözümdür.

## Güvenlik ve Mimari

- **Şifre veya API Anahtarı Saklanmaz:** Proje hiçbir noktada Steam kullanıcı adınızı, parolanızı veya Steam Web API anahtarınızı istemez ve saklamaz.
- **Aktif Tarayıcı Oturumu:** Tarayıcı eklentisi yalnızca tarayıcınızda açık olan `https://store.steampowered.com` oturumunun `sessionid` çerezini kullanır.
- **Yerel CLI Oturumu:** Terminal uygulaması çerezleri yalnızca yerel `cli/session.json` dosyasında saklar; bu dosya `.gitignore` içinde tanımlıdır.

## Proje Yapısı

- `/extension` — PC (Chrome, Edge, Brave) ve Android (Kiwi, Mises) tarayıcıları için Manifest V3 eklentisi
- `/cli` — Android Termux ve PC terminali için `requests` + `rich` tabanlı interaktif konsol uygulaması (`steam_claimer.py`)
- `/src` & `/server.ts` — Canlı ücretsiz oyun tarayıcısı, eklenti/CLI simülatörü ve tek tıkla `.zip` indirme paneli

---

## Kurulum Adımları

### 1. PC Chrome / Edge / Brave Kurulumu

1. Bu projeyi bilgisayarınıza indirin (veya web panelinden eklentiyi `.zip` olarak indirip bir klasöre çıkarın).
2. Tarayıcınızın adres çubuğuna aşağıdakilerden uygun olanını yazıp **Enter** tuşuna basın:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
3. Sağ üst köşeden **Geliştirici modu (Developer mode)** anahtarını açın.
4. **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıklayın.
5. Projenin içindeki `/extension` klasörünü seçin.
6. Tarayıcınızda `https://store.steampowered.com` adresine girip Steam hesabınıza giriş yapın. Sağ alt köşede açılıp kapanabilen **Steam Ücretsiz Oyun Toplayıcı** kontrol paneli otomatik olarak görünecektir.

> **Not:** `manifest.json` dosyası harici PNG ikon referansı içermez; bu nedenle paketlenmemiş yüklemelerde eksik ikon hatası vermez.

---

### 2. Android Mobil Kurulumu (Kiwi Browser veya Mises Browser)

1. Android cihazınıza Google Play üzerinden **Kiwi Browser** veya **Mises Browser** uygulamasını yükleyin.
2. `/extension` klasörünün içindeki tüm dosyaları (`manifest.json`, `background.js`, `content.js`, `popup.html`, `popup.css`, `popup.js`) bir `.zip` arşivine sıkıştırın (veya web panelindeki **Eklentiyi İndir (.zip)** butonunu kullanın).
3. Tarayıcı menüsünden **Uzantılar (Extensions)** sayfasını açın (`chrome://extensions`).
4. Sağ üstten **Geliştirici modu (Developer mode)** anahtarını aktif edin.
5. **+(from .zip/.crx/.user.js)** butonuna dokunun ve hazırladığınız `.zip` dosyasını seçin.
6. Tarayıcıda `https://store.steampowered.com` adresine gidip Steam oturumunuzu açın. Hem sayfa içi yüzen paneli hem de eklenti menüsünü kullanabilirsiniz.

---

### 3. Android Termux ve PC Terminal Kurulumu

#### Gereksinimler
- Python 3.9 veya üzeri
- `pip` paket yöneticisi

#### Kurulum ve İlk Çalıştırma

**PC Terminali (Linux / macOS / Windows):**
```bash
cd cli
pip install -r requirements.txt
python steam_claimer.py
```

**Android Termux:**
```bash
pkg update && pkg upgrade -y
pkg install python git -y
cd cli
pip install -r requirements.txt
python steam_claimer.py
```

#### İlk Çalıştırmada Çerez Girme
İlk çalıştırmada uygulama sizden Steam tarayıcı çerezleriniz olan `sessionid` ve `steamLoginSecure` değerlerini ister ve bunları yerel `cli/session.json` dosyasına kaydeder. Çerezleri güncellemek istediğinizde şu komutu çalıştırabilirsiniz:
```bash
python steam_claimer.py --oturum-sifirla
```

#### Tam Otomatik Arka Plan Modu (`--oto`)
Termux veya PC üzerinde `cron` / zamanlanmış görevlerle kullanıcı onayı beklemeden tüm yeni ücretsiz oyunları otomatik toplamak için `--oto` parametresini kullanın:
```bash
python steam_claimer.py --oto
```

Örnek Linux/Termux `cron` satırı (her 6 saatte bir otomatik kontrol):
```cron
0 */6 * * * cd /dosya/yolu/cli && python3 steam_claimer.py --oto >> claimer.log 2>&1
```
