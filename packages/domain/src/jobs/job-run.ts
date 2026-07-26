import { randomUUID } from "node:crypto";

export const jobStatuses = [
  "PENDING",
  "RUNNING",
  "CANCELLATION_REQUESTED",
  "CANCELLED",
  "COMPLETED",
  "FAILED",
] as const;

export type JobStatus = (typeof jobStatuses)[number];

export interface JobCheckpoint {
  id: string;
  jobRunId: string;
  sequence: number;
  step: string;
  cursor: number;
  data: Readonly<Record<string, unknown>>;
  createdAt: Date;
}

export interface JobRun {
  id: string;
  workspaceId: string;
  type: string;
  status: JobStatus;
  totalItems: number;
  processedItems: number;
  currentStep: string;
  cancellationRequestedAt?: Date;
  leaseOwner?: string;
  leaseExpiresAt?: Date;
  heartbeatAt?: Date;
  fencingToken: number;
  lastCheckpoint?: JobCheckpoint;
  createdAt: Date;
  updatedAt: Date;
}

export function createJobRun(input: {
  workspaceId: string;
  type: string;
  totalItems: number;
}): JobRun {
  const now = new Date();
  return {
    id: randomUUID(),
    workspaceId: input.workspaceId,
    type: input.type,
    status: "PENDING",
    totalItems: input.totalItems,
    processedItems: 0,
    currentStep: "INITIALIZE",
    fencingToken: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function requestJobCancellation(job: JobRun): JobRun {
  if (["COMPLETED", "FAILED", "CANCELLED"].includes(job.status)) {
    return job;
  }
  const now = new Date();
  return {
    ...job,
    status: "CANCELLATION_REQUESTED",
    cancellationRequestedAt: now,
    updatedAt: now,
  };
}

export function addCheckpoint(
  job: JobRun,
  input: Omit<JobCheckpoint, "id" | "jobRunId" | "sequence" | "createdAt">,
): JobRun {
  const checkpoint: JobCheckpoint = {
    ...input,
    id: randomUUID(),
    jobRunId: job.id,
    sequence: (job.lastCheckpoint?.sequence ?? 0) + 1,
    createdAt: new Date(),
  };
  return {
    ...job,
    processedItems: input.cursor,
    currentStep: input.step,
    lastCheckpoint: checkpoint,
    updatedAt: checkpoint.createdAt,
  };
}
