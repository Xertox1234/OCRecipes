/**
 * Imported before anything that opens a pool: the made-up people live in
 * memory, so a read that slips past them must fail, not reach a database.
 */
process.env.DATABASE_URL = "postgres://eval@127.0.0.1:1/none";
