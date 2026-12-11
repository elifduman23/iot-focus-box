// 1. BLYNK KİMLİK BİLGİLERİ
#define BLYNK_TEMPLATE_ID "GIZLI_BLYNK_TEMPLATE_ID"
#define BLYNK_TEMPLATE_NAME "Odaklanma Kutusu"
#define BLYNK_AUTH_TOKEN "GIZLI_BLYNK_AUTH_TOKEN"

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
bool seansBittiBekliyor = false;
unsigned long baslangicZamani = 0;

int basariliSayac = 0;
int basarisizSayac = 0;

BLYNK_WRITE(V0) {
  int gelenDakika = param.asInt();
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

  // Seans başarıyla bittiyse kapağın açılmasını bekle
  if (seansBittiBekliyor) {
    if (!kapakKapali) {
      seansBittiBekliyor = false;
      Blynk.virtualWrite(V1, "Hazir");
      Serial.println("Kapak acildi, yeni seans icin hazir.");
    }
    return;
  }

  // 1. Alarm çalıyorsa susturma butonunu bekle
  if (alarmCalisiyor) {
    if (resetBasildi) {
      alarmCalisiyor = false;
      digitalWrite(kirmiziLed, LOW);
      digitalWrite(buzzerPin, LOW);
      Blynk.virtualWrite(V1, "Hazir");
      Serial.println("Sistem sifirlandi.");
      delay(300);
    }
    return;
  }

  // 2. Kapak kapandıysa odaklanmayı başlat
  if (!odakModu && kapakKapali) {
    odakModu = true;
    baslangicZamani = millis();
    digitalWrite(yesilLed, HIGH);
    Blynk.virtualWrite(V1, "Odaklaniyor...");
    Serial.println("Odaklanma Modu BASLADI!");
  }

  // 3. Odaklanma aktifken kontrol et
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
      seansBittiBekliyor = true;
      basariliSayac++;

      digitalWrite(yesilLed, LOW);

      Blynk.virtualWrite(V1, "Tebrikler! Tamamlandi");
      Blynk.virtualWrite(V2, basariliSayac);
      Serial.println("BASARILI SEANS kaydedildi.");
    }
  }
}
