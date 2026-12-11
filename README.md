# IoT Tabanlı Akıllı Odaklanma ve Dijital Detoks Kutusu
<img width="1914" height="914" alt="image" src="https://github.com/user-attachments/assets/d3de2d45-aee5-4c54-b6c0-496f3c04f5e2" />

**ESP32**, **Blynk Cloud** ve özel tasarım **HTML/CSS/JavaScript** web kontrol paneli kullanılarak geliştirilmiş, internet üzerinden çift yönlü (two-way) çalışabilen akıllı Pomodoro ve dijital detoks kutusu. Ders çalışma veya masa başı iş süreçlerinde akıllı telefon kaynaklı dikkat dağınıklığını azaltmak amacıyla fiziksel kapak algılama donanımı ile gerçek zamanlı bulut takibini bir araya getirir.

🌐 **Canlı Web Kontrol Paneli:** [https://elifduman23.github.io/iot-focus-box/](https://elifduman23.github.io/iot-focus-box/)

---

## Proje Hakkında

Kullanıcı telefonunu kutunun içine yerleştirip kapağı kapattığında sistem engellemesiz (non-blocking) Pomodoro geri sayımını başlatır. Belirlenen hedef süre dolmadan kutu kapağı erken açılırsa cihaz anında yerel sesli ve görsel alarm (Kırmızı LED + Aktif Buzzer) üretir; bu alarm yalnızca kutu üzerindeki fiziksel sıfırlama (Reset) butonuna basılarak susturulabilir ve kural ihlali otomatik olarak buluta kaydedilir.

Yalnızca yerel Wi-Fi ağıyla sınırlı kalmayan bu sistem, internet üzerinden **Blynk Cloud** sunucularıyla haberleşerek hem resmi Blynk arayüzünden hem de özel geliştirilen mobil uyumlu web panelinden uzaktan kontrol imkânı sunar.

---

## Öne Çıkan Özellikler

* **Çift Yönlü Uzaktan IoT Kontrolü:** İnternet erişimi olan herhangi bir konumdan hedef odaklanma süresini (`V0`) güncelleyebilme ve cihazın anlık durumunu (`V1`) ile seans istatistiklerini (`V2`, `V3`) canlı izleyebilme.
* **Engellemesiz (Non-Blocking) Gömülü Yazılım:** ESP32 üzerinde `millis()` tabanlı durum makinesi (state machine) mimarisi kullanarak buton okumalarını, alarm kontrolünü ve bulut senkronizasyonunu işlemciyi kilitlemeden eş zamanlı yürütme.
* **Donanımsal Kapak Güvenliği ve Kilitli Alarm:** Kutu kapağının durumunu mekanik kapak anahtarı (`GPIO 18`) ile denetleme; erken açılma durumunda sistem fiziksel sıfırlama butonuna (`GPIO 19`) basılana kadar alarm durumunda kalma.
* **Özel Web Arayüzü ve Canlı Geri Sayım:** Blynk Cloud HTTP REST API uç noktaları (`isHardwareConnected`, `get`, `update`) üzerinden haberleşen ve odaklanma başladığında tarayıcı üzerinde saniye hassasiyetinde (`DD:SS` / `SS:DD:SS`) canlı geri sayım gösteren koyu temalı web arayüzü.

---

## Devre Şeması ve Pin Bağlantıları

![Devre Şeması](circuit-diagram.png)

### Bileşenler ve Bağlantı Tablosu

| Bileşen | ESP32 Pini | Görevi |
| :--- | :--- | :--- |
| **Kapak Butonu (Push Button)** | `GPIO 18` (`D18`) | Kutu kapağının kapalı olup olmadığını algılar (`INPUT_PULLUP`) |
| **Sıfırlama / Reset Butonu** | `GPIO 19` (`D19`) | İhlal alarmını susturur ve sistemi başlangıç durumuna döndürür (`INPUT_PULLUP`) |
| **Kırmızı Durum LED'i (+ 330 Ω Direnç)** | `GPIO 25` (`D25`) | Süre dolmadan kapak açıldığında kural ihlalini görsel olarak bildirir |
| **Yeşil Durum LED'i (+ 330 Ω Direnç)** | `GPIO 26` (`D26`) | Aktif odaklanma seansının devam ettiğini gösterir |
| **Aktif Buzzer** | `GPIO 27` (`D27`) | Kural ihlali durumunda sesli uyarı verir |

---

## Bulut Mimarisi (Blynk Sanal Pinleri)

| Sanal Pin | Veri Yönü | Veri Tipi | Açıklama |
| :--- | :--- | :--- | :--- |
| **`V0`** | Bulut ➔ ESP32 | Integer | Dakika cinsinden hedef odaklanma süresi |
| **`V1`** | ESP32 ➔ Bulut | String | Anlık sistem durumu (`Hazir`, `Odaklaniyor...`, `IHLAL! Kapak Acildi`, `Tebrikler! Tamamlandi`) |
| **`V2`** | ESP32 ➔ Bulut | Integer | Başarıyla tamamlanan toplam odaklanma seansı sayısı |
| **`V3`** | ESP32 ➔ Bulut | Integer | Erken kapak açılmasıyla sonuçlanan toplam başarısız seans sayısı |

---

## Klasör Yapısı

```text
iot-focus-box/
├── index.html              # Mobil uyumlu web kontrol paneli iskeleti
├── style.css               # Koyu tema arayüz stilleri ve dinamik durum renkleri
├── app.js                  # Blynk REST API istemcisi ve tarayıcı geri sayım sayacı
├── circuit-diagram.png     # Devre bağlantı şeması görseli
├── firmware/
│   └── iot_focus_box.ino   # ESP32 Arduino C++ gömülü yazılım kodu
└── README.md               # Proje dokümantasyonu
