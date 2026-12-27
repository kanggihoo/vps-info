CREATE TABLE "notification_attempt" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_attempt_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"outbox_id" bigint NOT NULL,
	"action" text NOT NULL,
	"scheduled_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status_code" integer,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "notification_outbox" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_outbox_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"entry_id" bigint NOT NULL,
	"idempotency_key" text NOT NULL,
	"topic" text NOT NULL,
	"sequence_id" text NOT NULL,
	"action" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"url" text NOT NULL,
	"priority" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scheduled_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"last_error" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "notification_outbox_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "notification_status" CHECK ("notification_outbox"."status" in ('pending','processing','accepted','failed','expired','cancelled')),
	CONSTRAINT "notification_action" CHECK ("notification_outbox"."action" in ('publish','schedule','cancel')),
	CONSTRAINT "notification_schedule" CHECK (("notification_outbox"."action" = 'publish') = ("notification_outbox"."scheduled_at" is null))
);
--> statement-breakpoint
ALTER TABLE "collector_heartbeat" ADD COLUMN "notification_revision" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_attempt" ADD CONSTRAINT "notification_attempt_outbox_id_notification_outbox_id_fk" FOREIGN KEY ("outbox_id") REFERENCES "public"."notification_outbox"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_entry_id_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_attempt_outbox_index" ON "notification_attempt" USING btree ("outbox_id","id");--> statement-breakpoint
CREATE INDEX "notification_due_index" ON "notification_outbox" USING btree ("next_attempt_at","id") WHERE "notification_outbox"."status" in ('pending','processing');--> statement-breakpoint
CREATE INDEX "notification_entry_index" ON "notification_outbox" USING btree ("entry_id");--> statement-breakpoint
COMMENT ON COLUMN "collector_heartbeat"."notification_revision" IS '발송 요청 세대. 관리자 재발송과 단발 수집의 변경도 상주 수집기에 전달한다.';--> statement-breakpoint
COMMENT ON TABLE "notification_outbox" IS 'Entry와 함께 저장하는 논리 알림과 현재 처리 상태';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."id" IS '알림 번호';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."entry_id" IS '원본 Entry 번호';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."idempotency_key" IS 'Feed와 논리 알림을 구분하는 중복 방지 키';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."topic" IS 'ntfy 발송 토픽';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."sequence_id" IS 'ntfy 예약 교체 및 취소에 쓰는 고정 식별자';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."action" IS '즉시 발송, 예약 등록, 예약 취소';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."title" IS '알림 제목';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."message" IS '알림 본문';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."url" IS '사용자가 열 수 있는 원문 링크';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."priority" IS 'ntfy 우선순위';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."status" IS '대기, 처리 중, 서버 접수, 실패, 만료, 취소';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."created_at" IS '최초 알림 생성 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."scheduled_at" IS 'ntfy 예약 발송 시각. 즉시 발송은 비어 있다.';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."expires_at" IS '이 작업을 시도할 수 있는 기한';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."next_attempt_at" IS '대기 중에는 다음 요청 시각, 처리 중에는 선점 만료 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."accepted_at" IS 'ntfy가 현재 작업을 접수한 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."acknowledged_at" IS '관리자가 최종 실패를 확인한 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."last_error" IS '가장 최근의 안전한 오류 요약';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."attempt_count" IS '현재 버전에서 시도한 횟수';--> statement-breakpoint
COMMENT ON COLUMN "notification_outbox"."revision" IS '작업 변경과 수동 재시도 시 이전 응답을 구분하는 버전';--> statement-breakpoint
COMMENT ON TABLE "notification_attempt" IS '예약 변경과 수동 재발송을 포함한 발송 요청별 기록';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."id" IS '시도 번호';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."outbox_id" IS '논리 알림 번호';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."action" IS '시도 당시의 작업 종류';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."scheduled_at" IS '시도 당시의 예약 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."started_at" IS '요청 준비 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."finished_at" IS '응답 또는 중단을 기록한 시각';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."status_code" IS 'ntfy HTTP 상태 코드';--> statement-breakpoint
COMMENT ON COLUMN "notification_attempt"."error" IS '오류 요약. 성공 시 비어 있다.';
