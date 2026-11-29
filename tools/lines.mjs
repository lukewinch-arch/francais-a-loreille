// Lists every line the course can speak, for render.py. Usage: node tools/lines.mjs > lines.json
import { readFileSync } from "node:fs";
import { indexCourse, allLines } from "../js/engine.js";
const course = JSON.parse(readFileSync(new URL("../course.json", import.meta.url)));
process.stdout.write(JSON.stringify(allLines(indexCourse(course)), null, 0));
