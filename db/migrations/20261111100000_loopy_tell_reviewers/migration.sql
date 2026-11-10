-- S8: I6's "Tell reviewers", the mark that a card's owner sent it to reviewers after cancelling it. Additive: a nullable column.
ALTER TABLE "PendingAction" ADD COLUMN "toldAt" TIMESTAMP(3);
