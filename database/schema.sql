-- JATAS schema exported from migrated PostgreSQL. Use Alembic for upgrades.

CREATE TABLE candidates (
	full_name VARCHAR(100) NOT NULL, 
	email VARCHAR(254) NOT NULL, 
	undergraduate_major VARCHAR(200), 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT candidates_pkey PRIMARY KEY (id), 
	CONSTRAINT candidates_email_key UNIQUE NULLS DISTINCT (email), 
	CONSTRAINT candidates_check CHECK (updated_at >= created_at), 
	CONSTRAINT candidates_email_check CHECK (email::text = lower(TRIM(BOTH FROM email))), 
	CONSTRAINT candidates_full_name_check CHECK (length(TRIM(BOTH FROM full_name)) > 0), 
	CONSTRAINT candidates_version_check CHECK (version >= 1)
);

CREATE TABLE companies (
	name VARCHAR(200) NOT NULL, 
	industry VARCHAR(100), 
	website VARCHAR(2048), 
	location VARCHAR(200), 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT companies_pkey PRIMARY KEY (id), 
	CONSTRAINT companies_check CHECK (updated_at >= created_at), 
	CONSTRAINT companies_name_check CHECK (length(TRIM(BOTH FROM name)) > 0), 
	CONSTRAINT companies_version_check CHECK (version >= 1)
);

CREATE TABLE dataset_metadata (
	singleton_id SMALLINT NOT NULL, 
	dataset_id VARCHAR(64) NOT NULL, 
	profile VARCHAR(16) NOT NULL, 
	parameters JSONB NOT NULL, 
	generator_version VARCHAR(64) NOT NULL, 
	table_counts JSONB NOT NULL, 
	data_checksum VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	CONSTRAINT dataset_metadata_pkey PRIMARY KEY (singleton_id), 
	CONSTRAINT dataset_metadata_profile_check CHECK (profile::text = ANY (ARRAY['golden'::character varying, 'demo'::character varying, 'benchmark'::character varying]::text[])), 
	CONSTRAINT dataset_metadata_singleton_id_check CHECK (singleton_id = 1)
);

CREATE TABLE job_listings (
	company_id BIGINT NOT NULL, 
	title VARCHAR(200) NOT NULL, 
	location VARCHAR(200), 
	employment_type VARCHAR(20) NOT NULL, 
	source_url VARCHAR(2048), 
	description TEXT DEFAULT ''::text NOT NULL, 
	deadline DATE, 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT job_listings_pkey PRIMARY KEY (id), 
	CONSTRAINT job_listings_company_id_fkey FOREIGN KEY(company_id) REFERENCES companies (id) ON DELETE RESTRICT, 
	CONSTRAINT job_listings_check CHECK (updated_at >= created_at), 
	CONSTRAINT job_listings_employment_type_check CHECK (employment_type::text = ANY (ARRAY['FullTime'::character varying, 'PartTime'::character varying, 'Internship'::character varying, 'Contract'::character varying]::text[])), 
	CONSTRAINT job_listings_title_check CHECK (length(TRIM(BOTH FROM title)) > 0), 
	CONSTRAINT job_listings_version_check CHECK (version >= 1)
);

CREATE TABLE applications (
	candidate_id BIGINT NOT NULL, 
	job_id BIGINT NOT NULL, 
	status VARCHAR(16) DEFAULT 'Draft'::character varying NOT NULL, 
	source VARCHAR(80), 
	notes TEXT DEFAULT ''::text NOT NULL, 
	applied_at TIMESTAMP WITH TIME ZONE, 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT applications_pkey PRIMARY KEY (id), 
	CONSTRAINT applications_candidate_id_fkey FOREIGN KEY(candidate_id) REFERENCES candidates (id) ON DELETE RESTRICT, 
	CONSTRAINT applications_job_id_fkey FOREIGN KEY(job_id) REFERENCES job_listings (id) ON DELETE RESTRICT, 
	CONSTRAINT uq_application_candidate_job UNIQUE NULLS DISTINCT (candidate_id, job_id), 
	CONSTRAINT applications_check CHECK (updated_at >= created_at), 
	CONSTRAINT applications_check1 CHECK (applied_at IS NULL OR applied_at >= created_at), 
	CONSTRAINT applications_check2 CHECK (status::text <> 'Draft'::text OR applied_at IS NULL), 
	CONSTRAINT applications_check3 CHECK ((status::text = ANY (ARRAY['Draft'::character varying, 'Withdrawn'::character varying]::text[])) OR applied_at IS NOT NULL), 
	CONSTRAINT applications_version_check CHECK (version >= 1), 
	CONSTRAINT ck_application_status CHECK (status::text = ANY (ARRAY['Draft'::character varying, 'Applied'::character varying, 'Screening'::character varying, 'Interview'::character varying, 'Offer'::character varying, 'Rejected'::character varying, 'Withdrawn'::character varying]::text[]))
);

CREATE TABLE application_status_history (
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	application_id BIGINT NOT NULL, 
	sequence_no INTEGER NOT NULL, 
	from_status VARCHAR(16), 
	to_status VARCHAR(16) NOT NULL, 
	occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT application_status_history_pkey PRIMARY KEY (id), 
	CONSTRAINT application_status_history_application_id_fkey FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE, 
	CONSTRAINT uq_history_sequence UNIQUE NULLS DISTINCT (application_id, sequence_no), 
	CONSTRAINT application_status_history_check CHECK (sequence_no = 1 AND from_status IS NULL AND to_status::text = 'Draft'::text OR sequence_no > 1 AND from_status IS NOT NULL AND from_status::text <> to_status::text), 
	CONSTRAINT application_status_history_from_status_check CHECK (from_status IS NULL OR (from_status::text = ANY (ARRAY['Draft'::character varying, 'Applied'::character varying, 'Screening'::character varying, 'Interview'::character varying, 'Offer'::character varying, 'Rejected'::character varying, 'Withdrawn'::character varying]::text[]))), 
	CONSTRAINT application_status_history_sequence_no_check CHECK (sequence_no >= 1), 
	CONSTRAINT application_status_history_to_status_check CHECK (to_status::text = ANY (ARRAY['Draft'::character varying, 'Applied'::character varying, 'Screening'::character varying, 'Interview'::character varying, 'Offer'::character varying, 'Rejected'::character varying, 'Withdrawn'::character varying]::text[]))
);

CREATE TABLE interviews (
	application_id BIGINT NOT NULL, 
	round_no SMALLINT NOT NULL, 
	interview_type VARCHAR(16) NOT NULL, 
	scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	location VARCHAR(500), 
	outcome VARCHAR(16) DEFAULT 'Pending'::character varying NOT NULL, 
	notes TEXT DEFAULT ''::text NOT NULL, 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT interviews_pkey PRIMARY KEY (id), 
	CONSTRAINT interviews_application_id_fkey FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE, 
	CONSTRAINT uq_interview_round UNIQUE NULLS DISTINCT (application_id, round_no), 
	CONSTRAINT interviews_check CHECK (updated_at >= created_at), 
	CONSTRAINT interviews_interview_type_check CHECK (interview_type::text = ANY (ARRAY['Phone'::character varying, 'Video'::character varying, 'Onsite'::character varying, 'Other'::character varying]::text[])), 
	CONSTRAINT interviews_outcome_check CHECK (outcome::text = ANY (ARRAY['Pending'::character varying, 'Passed'::character varying, 'Failed'::character varying, 'Cancelled'::character varying]::text[])), 
	CONSTRAINT interviews_round_no_check CHECK (round_no >= 1 AND round_no <= 100), 
	CONSTRAINT interviews_version_check CHECK (version >= 1)
);

CREATE TABLE offers (
	application_id BIGINT NOT NULL, 
	received_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	amount NUMERIC(14, 2), 
	currency VARCHAR(3) DEFAULT 'HKD'::character varying NOT NULL, 
	pay_period VARCHAR(8) NOT NULL, 
	expires_on DATE, 
	decision VARCHAR(8) DEFAULT 'Pending'::character varying NOT NULL, 
	decided_at TIMESTAMP WITH TIME ZONE, 
	notes TEXT DEFAULT ''::text NOT NULL, 
	id BIGINT GENERATED ALWAYS AS IDENTITY (INCREMENT BY 1 START WITH 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE), 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT offers_pkey PRIMARY KEY (id), 
	CONSTRAINT offers_application_id_fkey FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE, 
	CONSTRAINT offers_application_id_key UNIQUE NULLS DISTINCT (application_id), 
	CONSTRAINT offers_amount_check CHECK (amount >= 0::numeric), 
	CONSTRAINT offers_check CHECK (updated_at >= created_at), 
	CONSTRAINT offers_check1 CHECK (decision::text = 'Pending'::text AND decided_at IS NULL OR decision::text <> 'Pending'::text AND decided_at IS NOT NULL), 
	CONSTRAINT offers_check2 CHECK (decided_at IS NULL OR decided_at >= received_at), 
	CONSTRAINT offers_check3 CHECK (expires_on IS NULL OR expires_on >= (received_at AT TIME ZONE 'Asia/Hong_Kong'::text)::date), 
	CONSTRAINT offers_currency_check CHECK (currency::text ~ '^[A-Z]{3}$'::text), 
	CONSTRAINT offers_decision_check CHECK (decision::text = ANY (ARRAY['Pending'::character varying, 'Accepted'::character varying, 'Declined'::character varying, 'Expired'::character varying]::text[])), 
	CONSTRAINT offers_pay_period_check CHECK (pay_period::text = ANY (ARRAY['Monthly'::character varying, 'Annual'::character varying]::text[])), 
	CONSTRAINT offers_version_check CHECK (version >= 1)
);

CREATE INDEX ix_job_listings_company_id ON job_listings (company_id);

CREATE INDEX ix_app_candidate_applied ON applications (candidate_id, applied_at) WHERE (applied_at IS NOT NULL);

CREATE INDEX ix_app_candidate_created ON applications (candidate_id, created_at DESC, id DESC);

CREATE INDEX ix_app_candidate_status_created ON applications (candidate_id, status, created_at DESC, id DESC);

CREATE INDEX ix_applications_job_id ON applications (job_id);
