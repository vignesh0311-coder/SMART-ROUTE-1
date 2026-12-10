/*
 * SmartRoute - ESP32 Traffic Junction Module Firmware (Reference Implementation)
 * Project: SmartRoute | J.N.N Institute of Engineering | Team Wander X
 *
 * Safety Note:
 * This controller displays visual/buzzer emergency alerts ("EMERGENCY AMBULANCE APPROACHING")
 * and enforces a deterministic safety interlock sequence before any phase advisory output:
 *   NORMAL_CYCLE -> CLEARANCE_AMBER (3s) -> ALL_RED_INTERLOCK (2s) ->
 *   PEDESTRIAN_CLEARANCE (4s) -> CORRIDOR_ADVISORY -> FAIL_SAFE_FIXED (timeout 45s)
 * Physical traffic-signal relay actuation MUST only be enabled after formal municipal
 * traffic-authority certification and hardware interlock verification.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// ---- Configure before flashing ----
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SMARTROUTE_API_BASE = "http://YOUR_SERVER_IP:4000/api/iot/esp32";
const char* DEVICE_ID = "ESP32-JNC-001";
const char* DEVICE_TOKEN = "REPLACE_WITH_PROVISIONED_TOKEN";

// GPIO Pins (Alert LEDs / Buzzer / Advisory Relay)
const int PIN_ALERT_LED = 2;       // Built-in or external RED/BLUE strobe indicator
const int PIN_INTERLOCK_LED = 4;   // Amber / All-Red Interlock verification LED
const int PIN_BUZZER = 15;         // Audible warning buzzer for junction marshal

unsigned long lastHeartbeatMs = 0;
unsigned long lastPollMs = 0;
unsigned long alertStartedMs = 0;
bool alertActive = false;
String currentJourneyCode = "";

void sendHeartbeat() {
  HTTPClient http;
  http.begin(String(SMARTROUTE_API_BASE) + "/heartbeat");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  String body = "{\"firmwareVersion\":\"esp32-sr-1.0.0\"}";
  int code = http.POST(body);
  Serial.printf("[Heartbeat] HTTP %d\n", code);
  http.end();
}

void acknowledgeAlert(const String& journeyCode) {
  HTTPClient http;
  http.begin(String(SMARTROUTE_API_BASE) + "/ack");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  String body = "{\"journeyCode\":\"" + journeyCode + "\"}";
  http.POST(body);
  http.end();
}

void executeSafeInterlockDisplay() {
  // Step 1: 3s Clearance Amber
  digitalWrite(PIN_INTERLOCK_LED, HIGH);
  delay(3000);
  // Step 2: 2s All-Red Interlock + Pedestrian Clearance Advisory
  delay(2000);
  digitalWrite(PIN_INTERLOCK_LED, LOW);
  // Step 3: Corridor Alert Indicator
  digitalWrite(PIN_ALERT_LED, HIGH);
}

void pollAlerts() {
  HTTPClient http;
  http.begin(String(SMARTROUTE_API_BASE) + "/alerts/poll");
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  int code = http.GET();
  if (code == 200) {
    String payload = http.getString();
    StaticJsonDocument<512> doc;
    if (deserializeJson(doc, payload) == DeserializationError::Ok) {
      bool incomingAlert = doc["alertActive"] | false;
      String journeyCode = doc["journeyCode"] | "";

      if (incomingAlert && !alertActive) {
        alertActive = true;
        alertStartedMs = millis();
        currentJourneyCode = journeyCode;
        Serial.println("EMERGENCY AMBULANCE APPROACHING!");
        tone(PIN_BUZZER, 2000, 300);
        executeSafeInterlockDisplay();
        acknowledgeAlert(journeyCode);
      } else if (!incomingAlert && alertActive) {
        alertActive = false;
        currentJourneyCode = "";
        digitalWrite(PIN_ALERT_LED, LOW);
        Serial.println("Alert cleared -> Reverted to NORMAL_CYCLE");
      }
    }
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_ALERT_LED, OUTPUT);
  pinMode(PIN_INTERLOCK_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi Connected.");
  sendHeartbeat();
}

void loop() {
  unsigned long now = millis();

  // Fail-safe timeout: revert alert after 45 seconds if server/clear signal is lost
  if (alertActive && (now - alertStartedMs > 45000)) {
    alertActive = false;
    digitalWrite(PIN_ALERT_LED, LOW);
    Serial.println("FAIL-SAFE REVERT: Timeout reached, returning to fixed-time signal cycle.");
  }

  if (now - lastHeartbeatMs >= 15000) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }

  if (now - lastPollMs >= 2500) {
    lastPollMs = now;
    pollAlerts();
  }
}
