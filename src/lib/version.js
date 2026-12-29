// نسخة الحزمة المدمجة في هذه البنية بالذات (أساس مقارنة تحديثات OTA) — تُحقن وقت البناء من package.json
export const APP_VERSION = import.meta.env?.APP_VERSION ?? '0.0.0';
