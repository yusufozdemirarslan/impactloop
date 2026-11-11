-- S9: G6's rollout filter. One save for several teams marks each of its entries with the save's first new id. Additive: a
-- nullable column; older entries keep none, since no batch is guessed.
ALTER TABLE "Intervention" ADD COLUMN "batchId" TEXT;
