// https://www.prisma.io/blog/testing-series-1-8eRB5p0Y8o#why-mock-prisma-client
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";

const prisma = mockDeep<PrismaClient>();

export function runBatch(operations: unknown) {
  if (!Array.isArray(operations))
    throw new TypeError("Expected a batch of database operations");
  return Promise.all(operations);
}

beforeEach(() => {
  mockReset(prisma);
});

// A delegate's default return type has every scalar and no relations. Real
// queries select a subset and may include nested records. Derive fixture
// fields from the generated payload so misspelled columns and wrong value
// types still fail the test build, including inside nested records.
type Models = Prisma.TypeMap["model"];
type Selection<Row> = Row extends (infer Item)[]
  ? Selection<Item>[]
  : Row extends { scalars: infer Scalars; objects: infer Relations }
    ? Partial<Scalars> & {
        [Key in keyof Relations]?: Selection<Relations[Key]>;
      } & { _count?: Partial<Record<keyof Relations, number>> }
    : Row;

type SingleRowOperation =
  | "findUnique"
  | "findUniqueOrThrow"
  | "findFirst"
  | "findFirstOrThrow"
  | "create"
  | "update"
  | "upsert"
  | "delete";
interface Fixture<Args, Result> {
  mockImplementation(read: (args: Args) => Promise<Result>): this;
  mockImplementationOnce(read: (args: Args) => Promise<Result>): this;
  mockResolvedValue(value: Result): this;
  mockResolvedValueOnce(value: Result): this;
}

type QueryFixtures = {
  [Name in keyof Models as Uncapitalize<Name>]: {
    [Operation in
      | SingleRowOperation
      | "findMany"
      | "updateMany"
      | "deleteMany"
      | "updateManyAndReturn"
      | "createManyAndReturn"]: Fixture<
      Models[Name]["operations"][Operation]["args"],
      Operation extends SingleRowOperation
        ?
            | Selection<Models[Name]["payload"]>
            | (Operation extends "findFirst" | "findUnique" ? null : never)
        : Operation extends "updateMany" | "deleteMany"
          ? Prisma.BatchPayload
          : Selection<Models[Name]["payload"]>[]
    >;
  };
};

// Async test callbacks return normal promises. Query calls keep Prisma's
// original signatures and response inference.
export default prisma as QueryFixtures & typeof prisma;
