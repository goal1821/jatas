CREATE TABLE candidates (
	full_name VARCHAR(100) NOT NULL CHECK (length(trim(full_name)) > 0), 
	email VARCHAR(254) NOT NULL CHECK (email = lower(trim(email))), 
	undergraduate_major VARCHAR(200), 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id), 
	UNIQUE (email)
);

CREATE TABLE companies (
	name VARCHAR(200) NOT NULL CHECK (length(trim(name)) > 0), 
	industry VARCHAR(100), 
	website VARCHAR(2048), 
	location VARCHAR(200), 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id)
);

CREATE TABLE dataset_metadata (
	singleton_id SMALLINT NOT NULL CHECK (singleton_id=1), 
	dataset_id VARCHAR(64) NOT NULL, 
	profile VARCHAR(16) NOT NULL CHECK (profile IN ('golden','demo','benchmark')), 
	parameters JSONB NOT NULL, 
	generator_version VARCHAR(64) NOT NULL, 
	table_counts JSONB NOT NULL, 
	data_checksum VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (singleton_id)
);

CREATE TABLE job_listings (
	company_id BIGINT NOT NULL, 
	title VARCHAR(200) NOT NULL CHECK (length(trim(title)) > 0), 
	location VARCHAR(200), 
	employment_type VARCHAR(20) NOT NULL CHECK (employment_type IN ('FullTime','PartTime','Internship','Contract')), 
	source_url VARCHAR(2048), 
	description TEXT DEFAULT '' NOT NULL, 
	deadline DATE, 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id), 
	FOREIGN KEY(company_id) REFERENCES companies (id) ON DELETE RESTRICT
);

CREATE TABLE applications (
	candidate_id BIGINT NOT NULL, 
	job_id BIGINT NOT NULL, 
	status VARCHAR(16) DEFAULT 'Draft' NOT NULL, 
	source VARCHAR(80), 
	notes TEXT DEFAULT '' NOT NULL, 
	applied_at TIMESTAMP WITH TIME ZONE, 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id), 
	CONSTRAINT uq_application_candidate_job UNIQUE (candidate_id, job_id), 
	CONSTRAINT ck_application_status CHECK (status IN ('Draft','Applied','Screening','Interview','Offer','Rejected','Withdrawn')), 
	CHECK (applied_at IS NULL OR applied_at >= created_at), 
	CHECK (status <> 'Draft' OR applied_at IS NULL), 
	CHECK (status IN ('Draft','Withdrawn') OR applied_at IS NOT NULL), 
	FOREIGN KEY(candidate_id) REFERENCES candidates (id) ON DELETE RESTRICT, 
	FOREIGN KEY(job_id) REFERENCES job_listings (id) ON DELETE RESTRICT
);

CREATE TABLE application_status_history (
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	application_id BIGINT NOT NULL, 
	sequence_no INTEGER NOT NULL, 
	from_status VARCHAR(16), 
	to_status VARCHAR(16) NOT NULL, 
	occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_history_sequence UNIQUE (application_id, sequence_no), 
	CHECK (sequence_no >= 1), 
	CHECK (to_status IN ('Draft','Applied','Screening','Interview','Offer','Rejected','Withdrawn')), 
	CHECK (from_status IS NULL OR from_status IN ('Draft','Applied','Screening','Interview','Offer','Rejected','Withdrawn')), 
	CHECK ((sequence_no = 1 AND from_status IS NULL AND to_status = 'Draft') OR (sequence_no > 1 AND from_status IS NOT NULL AND from_status <> to_status)), 
	FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE
);

CREATE TABLE interviews (
	application_id BIGINT NOT NULL, 
	round_no SMALLINT NOT NULL CHECK (round_no BETWEEN 1 AND 100), 
	interview_type VARCHAR(16) NOT NULL CHECK (interview_type IN ('Phone','Video','Onsite','Other')), 
	scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	location VARCHAR(500), 
	outcome VARCHAR(16) DEFAULT 'Pending' NOT NULL CHECK (outcome IN ('Pending','Passed','Failed','Cancelled')), 
	notes TEXT DEFAULT '' NOT NULL, 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id), 
	CONSTRAINT uq_interview_round UNIQUE (application_id, round_no), 
	FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE
);

CREATE TABLE offers (
	application_id BIGINT NOT NULL, 
	received_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	amount NUMERIC(14, 2) CHECK (amount >= 0), 
	currency VARCHAR(3) DEFAULT 'HKD' NOT NULL CHECK (currency ~ '^[A-Z]{3}$'), 
	pay_period VARCHAR(8) NOT NULL CHECK (pay_period IN ('Monthly','Annual')), 
	expires_on DATE, 
	decision VARCHAR(8) DEFAULT 'Pending' NOT NULL, 
	decided_at TIMESTAMP WITH TIME ZONE, 
	notes TEXT DEFAULT '' NOT NULL, 
	id BIGINT GENERATED ALWAYS AS IDENTITY, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL CHECK (updated_at >= created_at), 
	version INTEGER DEFAULT '1' NOT NULL CHECK (version >= 1), 
	PRIMARY KEY (id), 
	CHECK (decision IN ('Pending','Accepted','Declined','Expired')), 
	CHECK ((decision = 'Pending' AND decided_at IS NULL) OR (decision <> 'Pending' AND decided_at IS NOT NULL)), 
	CHECK (decided_at IS NULL OR decided_at >= received_at), 
	CHECK (expires_on IS NULL OR expires_on >= (received_at AT TIME ZONE 'Asia/Hong_Kong')::date), 
	UNIQUE (application_id), 
	FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE
);

CREATE INDEX ix_job_listings_company_id ON job_listings (company_id);
CREATE INDEX ix_applications_job_id ON applications (job_id);
