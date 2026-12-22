CREATE TABLE "deleted_feed" (
	"id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
COMMENT ON TABLE deleted_feed IS '관리자가 완전 삭제한 Feed의 자동 재등록 방지 목록';
--> statement-breakpoint
COMMENT ON COLUMN deleted_feed.id IS '재등록에서 제외할 코드 선언의 Feed ID';
