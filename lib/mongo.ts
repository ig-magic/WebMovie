import "server-only";
import { Db, MongoClient } from "mongodb";

type MongoGlobal = {
  clientPromise?: Promise<MongoClient>;
  dbPromise?: Promise<Db>;
};

const globalStore = globalThis as typeof globalThis & { __filesathiMongo?: MongoGlobal };
const store = (globalStore.__filesathiMongo ||= {});

export function hasMongoUri(): boolean {
  return Boolean(process.env.MONGODB_URI);
}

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
