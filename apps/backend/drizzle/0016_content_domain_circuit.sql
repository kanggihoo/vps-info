CREATE TABLE "content_domain_circuit" (
	"domain" text PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'closed' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"open_count" integer DEFAULT 0 NOT NULL,
	"next_allowed_at" timestamp with time zone,
	"opened_until" timestamp with time zone,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_domain_circuit_state_check" CHECK ("content_domain_circuit"."state" in ('closed', 'open', 'half_open'))
);
--> statement-breakpoint
COMMENT ON TABLE content_domain_circuit IS '본문 미리 수집에서 호스트별로 유지하는 요청 제한과 장애 상태';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.domain IS '소문자로 정규화한 원문 URL의 호스트 이름';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.state IS 'closed는 정상, open은 차단, half_open은 복구 확인 중';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.consecutive_failures IS '성공 이후 누적된 사이트 문제 횟수';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.open_count IS '성공 이후 연속 차단 횟수. 대기 시간 계산에 쓴다';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.next_allowed_at IS '성공 후 같은 도메인에 다시 요청할 수 있는 시각';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.opened_until IS '차단을 풀고 한 건을 확인할 수 있는 시각';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.last_error IS '마지막 원문 요청 오류 설명';
--> statement-breakpoint
COMMENT ON COLUMN content_domain_circuit.updated_at IS '서킷 상태를 마지막으로 갱신한 시각';
