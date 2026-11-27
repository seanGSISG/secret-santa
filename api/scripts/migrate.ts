import { openDatabase } from "../src/db/client";

// `just migrate` runs this script. `openDatabase` applies the migrations that are missing.
const database = await openDatabase();
await database.close();
console.log("The local database has all migrations.");
