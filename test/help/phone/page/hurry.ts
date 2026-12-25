// A test can make the waits of the app shorter before anything starts: /?silence=300&retry=20
import { waits } from "../../../../src/app/phone/waits.ts";

for (const [name, ms] of new URLSearchParams(location.search)) if (name in waits) waits[name as keyof typeof waits] = Number(ms);
