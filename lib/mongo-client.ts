import "server-only";
import { Db, MongoClient } from "mongodb";

type MongoGlobal = {
  clientPromise?: Promise<MongoClient>;
  dbPromise?: Promise<Db>;
};

const store = (globalThis as typeof globalThis & { __filesathiMongo?: MongoGlobal }).__filesathiMongo ||= {};

export async function getMongoDb(): Promise<Db> {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  if (!store.dbPromise) {
    store.dbPromise = (async () => {
      if (!store.clientPromise) {
        store.clientPromise = new MongoClient(process.env.MONGODB_URI!, {
          maxPoolSize: 5,
          serverSelectionTimeoutMS: 10000
        }).connect();
      }
      const client = await store.clientPromise;
      return client.db(process.env.MONGODB_DB || "filesathi");
    })().catch((error) => {
      store.clientPromise = undefined;
      store.dbPromise = undefined;
      throw error;
    });
  }
  return store.dbPromise;
}
