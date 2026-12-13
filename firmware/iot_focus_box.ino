// 1. BLYNK KİMLİK BİLGİLERİ
#define BLYNK_TEMPLATE_ID "TMPL6OF4Zr2dY"
#define BLYNK_TEMPLATE_NAME "New Template"
#define BLYNK_AUTH_TOKEN "YjI2s71px-5-2649vyRFrBa-h2lGabDY"

#define BLYNK_PRINT Serial

#include <WiFi.h>
#include <BlynkSimpleEsp32.h>

// 2. WI-FI BİLGİLERİ
char ssid[] = "WIFI_AG_ADI";
char pass[] = "WIFI_SIFRESI";

// 3. ESP32 PİN TANIMLAMALARI
const int kapakButonPin = 18;
const int resetButonPin = 19;
const int kirmiziLed = 25;
const int yesilLed = 26;
const int buzzerPin = 27;

// 4. DEĞİŞKENLER
unsigned long hedefSureMs = 25 * 60000UL; // Varsayılan 25 dakika
bool odakModu = false;
bool alarmCalisiyor = false;
bool kapakAcilmasiBekleniyor = false;
unsigned long baslangicZamani = 0;

int basariliSayac = 0;
int basarisizSayac = 0;

BLYNK_WRITE(V0) {
  int gelenDakika = param.asInt();
  if (gelenDakika < 1) gelenDakika = 1;
  hedefSureMs = gelenDakika * 60000UL;
  Serial.print("Yeni hedef sure ayarlandi: ");
  Serial.print(gelenDakika);
  Serial.println(" dakika");
}

BLYNK_CONNECTED() {
  Blynk.syncVirtual(V0);
  Blynk.virtualWrite(V1, "Hazir");
}

void setup() {
  Serial.begin(115200);

  pinMode(kirmiziLed, OUTPUT);
  pinMode(yesilLed, OUTPUT);
  pinMode(buzzerPin, OUTPUT);
  pinMode(kapakButonPin, INPUT_PULLUP);
  pinMode(resetButonPin, INPUT_PULLUP);

  Blynk.begin(BLYNK_AUTH_TOKEN, ssid, pass);
}

void loop() {
  Blynk.run();

  bool kapakKapali = (digitalRead(kapakButonPin) == LOW);
  bool resetBasildi = (digitalRead(resetButonPin) == LOW);

  // 1. Alarm çalıyorsa susturma butonunu bekle
  if (alarmCalisiyor) {
    if (resetBasildi) {
      alarmCalisiyor = false;
      odakModu = false;
      kapakAcilmasiBekleniyor = true;
      digitalWrite(kirmiziLed, LOW);
      digitalWrite(yesilLed, LOW);
      digitalWrite(buzzerPin, LOW);
      Blynk.virtualWrite(V1, "Hazir");
      Serial.println("Alarm susturuldu ve sistem sifirlandi.");
      delay(300);
    }
    return;
  }

  // 2. Seans bittiyse veya Reset'e basıldıysa yeni seans için önce butonun bırakılmasını bekle
  if (kapakAcilmasiBekleniyor) {
    if (!kapakKapali) {
      kapakAcilmasiBekleniyor = false;
      Blynk.virtualWrite(V1, "Hazir");
      Serial.println("Kapak acik, yeni seans icin hazir.");
    }
    return;
  }

  // 3. Kapak kapandıysa odaklanmayı sıfırdan başlat
  if (!odakModu && kapakKapali) {
    odakModu = true;
    baslangicZamani = millis();
    digitalWrite(yesilLed, HIGH);
    Blynk.virtualWrite(V1, "Odaklaniyor...");
    Serial.println("Odaklanma Modu BASLADI!");
  }

  // 4. Odaklanma aktifken kontrol et
  if (odakModu) {
    // Süre bitmeden kapak açılırsa İHLAL
    if (!kapakKapali) {
      odakModu = false;
      alarmCalisiyor = true;
      basarisizSayac++;

      digitalWrite(yesilLed, LOW);
      digitalWrite(kirmiziLed, HIGH);
      digitalWrite(buzzerPin, HIGH);

      Blynk.virtualWrite(V1, "IHLAL! Kapak Acildi");
      Blynk.virtualWrite(V3, basarisizSayac);
      Serial.println("IHLAL! Basarisiz seans kaydedildi.");
    }
    // Süre dolduysa BAŞARILI SEANS
    else if (millis() - baslangicZamani >= hedefSureMs) {
      odakModu = false;
      kapakAcilmasiBekleniyor = true;
      basariliSayac++;

      digitalWrite(yesilLed, LOW);

      Blynk.virtualWrite(V1, "Tebrikler! Tamamlandi");
      Blynk.virtualWrite(V2, basariliSayac);
      Serial.println("BASARILI SEANS kaydedildi.");
    }
  }
}
