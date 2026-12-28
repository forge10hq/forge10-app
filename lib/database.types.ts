
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "admin_emails": {
                  Row: {
                    "created_at": string,"email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ai_logs": {
                  Row: {
                    "created_at": string,"error": string | null,"id": string,"input_tokens": number | null,"latency_ms": number | null,"model": string,"ok": boolean,"output_tokens": number | null,"prompt_name": string,"ref_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error"?: string | null,"id"?: string,"input_tokens"?: number | null,"latency_ms"?: number | null,"model": string,"ok": boolean,"output_tokens"?: number | null,"prompt_name": string,"ref_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"error"?: string | null,"id"?: string,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string,"ok"?: boolean,"output_tokens"?: number | null,"prompt_name"?: string,"ref_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"builders": {
                  Row: {
                    "college_optional": string | null,"created_at": string,"full_name": string,"github_username": string | null,"grad_year_optional": number | null,"id": string,"links": NonNullable<Json>,"phone_optional": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "college_optional"?: string | null,"created_at"?: string,"full_name": string,"github_username"?: string | null,"grad_year_optional"?: number | null,"id": string,"links"?: NonNullable<Json>,"phone_optional"?: string | null
                  }
                  Update: {
                    "college_optional"?: string | null,"created_at"?: string,"full_name"?: string,"github_username"?: string | null,"grad_year_optional"?: number | null,"id"?: string,"links"?: NonNullable<Json>,"phone_optional"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "builders_id_fkey"
      columns: ["id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"challenges": {
                  Row: {
                    "ai_version": string | null,"approved_at": string | null,"brief_md": string,"created_at": string,"deliverables_md": string,"id": string,"interview_focus": (string)[],"role_id": string,"rubric": NonNullable<Json>,"starter_notes_md": string,"status": Database["public"]['Enums']["challenge_status"],"time_limit_hours": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_version"?: string | null,"approved_at"?: string | null,"brief_md"?: string,"created_at"?: string,"deliverables_md"?: string,"id"?: string,"interview_focus"?: (string)[],"role_id": string,"rubric"?: NonNullable<Json>,"starter_notes_md"?: string,"status"?: Database["public"]['Enums']["challenge_status"],"time_limit_hours"?: number,"title": string
                  }
                  Update: {
                    "ai_version"?: string | null,"approved_at"?: string | null,"brief_md"?: string,"created_at"?: string,"deliverables_md"?: string,"id"?: string,"interview_focus"?: (string)[],"role_id"?: string,"rubric"?: NonNullable<Json>,"starter_notes_md"?: string,"status"?: Database["public"]['Enums']["challenge_status"],"time_limit_hours"?: number,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "challenges_role_id_fkey"
      columns: ["role_id"]
isOneToOne: true
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "about": string | null,"created_at": string,"id": string,"name": string,"owner_id": string,"size_band": string | null,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "about"?: string | null,"created_at"?: string,"id"?: string,"name": string,"owner_id": string,"size_band"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "about"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"owner_id"?: string,"size_band"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "companies_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"feedback": {
                  Row: {
                    "created_at": string,"improvement": string,"model": string | null,"released_at": string | null,"strengths": (string)[],"submission_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"improvement": string,"model"?: string | null,"released_at"?: string | null,"strengths": (string)[],"submission_id": string
                  }
                  Update: {
                    "created_at"?: string,"improvement"?: string,"model"?: string | null,"released_at"?: string | null,"strengths"?: (string)[],"submission_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"interview_guest_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string,"id": string,"interview_id": string,"last_used_at": string | null,"revoked_at": string | null,"token_hash": string,"use_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at": string,"id"?: string,"interview_id": string,"last_used_at"?: string | null,"revoked_at"?: string | null,"token_hash": string,"use_count"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"id"?: string,"interview_id"?: string,"last_used_at"?: string | null,"revoked_at"?: string | null,"token_hash"?: string,"use_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "interview_guest_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "interview_guest_links_interview_id_fkey"
      columns: ["interview_id"]
isOneToOne: false
      referencedRelation: "interviews"
      referencedColumns: ["id"]
    }
                  ]
                },"interviews": {
                  Row: {
                    "ask_in_interview": string | null,"consent_at": string | null,"created_at": string,"ended_at": string | null,"expires_at": string | null,"id": string,"integrity": NonNullable<Json>,"invited_by": string | null,"last_error": string | null,"last_event_at": string | null,"mode": Database["public"]['Enums']["interview_mode"],"model": string | null,"plan": Json | null,"question_number": number,"report": Json | null,"scored_at": string | null,"scores": Json | null,"started_at": string | null,"status": Database["public"]['Enums']["interview_status"],"submission_id": string,"summary": string | null,"token_mints": number,"transcript": NonNullable<Json>,"turn_lock_until": string | null,"turn_seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "ask_in_interview"?: string | null,"consent_at"?: string | null,"created_at"?: string,"ended_at"?: string | null,"expires_at"?: string | null,"id"?: string,"integrity"?: NonNullable<Json>,"invited_by"?: string | null,"last_error"?: string | null,"last_event_at"?: string | null,"mode"?: Database["public"]['Enums']["interview_mode"],"model"?: string | null,"plan"?: Json | null,"question_number"?: number,"report"?: Json | null,"scored_at"?: string | null,"scores"?: Json | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["interview_status"],"submission_id": string,"summary"?: string | null,"token_mints"?: number,"transcript"?: NonNullable<Json>,"turn_lock_until"?: string | null,"turn_seq"?: number
                  }
                  Update: {
                    "ask_in_interview"?: string | null,"consent_at"?: string | null,"created_at"?: string,"ended_at"?: string | null,"expires_at"?: string | null,"id"?: string,"integrity"?: NonNullable<Json>,"invited_by"?: string | null,"last_error"?: string | null,"last_event_at"?: string | null,"mode"?: Database["public"]['Enums']["interview_mode"],"model"?: string | null,"plan"?: Json | null,"question_number"?: number,"report"?: Json | null,"scored_at"?: string | null,"scores"?: Json | null,"started_at"?: string | null,"status"?: Database["public"]['Enums']["interview_status"],"submission_id"?: string,"summary"?: string | null,"token_mints"?: number,"transcript"?: NonNullable<Json>,"turn_lock_until"?: string | null,"turn_seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "interviews_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "interviews_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "attempts": number,"batch_id": string | null,"created_at": string,"id": string,"last_error": string | null,"ref_id": string,"role_id": string | null,"run_after": string,"started_at": string | null,"status": Database["public"]['Enums']["job_status"],"type": Database["public"]['Enums']["job_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"batch_id"?: string | null,"created_at"?: string,"id"?: string,"last_error"?: string | null,"ref_id": string,"role_id"?: string | null,"run_after"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["job_status"],"type": Database["public"]['Enums']["job_type"],"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"batch_id"?: string | null,"created_at"?: string,"id"?: string,"last_error"?: string | null,"ref_id"?: string,"role_id"?: string | null,"run_after"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["job_status"],"type"?: Database["public"]['Enums']["job_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobs_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string | null,"id": string,"role": Database["public"]['Enums']["user_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string | null,"id": string,"role": Database["public"]['Enums']["user_role"]
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string | null,"id"?: string,"role"?: Database["public"]['Enums']["user_role"]
                  }
                  Relationships: [
                    
                  ]
                },"registrations": {
                  Row: {
                    "builder_id": string,"challenge_id": string,"created_at": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "builder_id": string,"challenge_id": string,"created_at"?: string,"id"?: string
                  }
                  Update: {
                    "builder_id"?: string,"challenge_id"?: string,"created_at"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "registrations_builder_id_fkey"
      columns: ["builder_id"]
isOneToOne: false
      referencedRelation: "builders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "registrations_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "company_id": string,"created_at": string,"deadline": string | null,"first_month_work": string | null,"generation_error": string | null,"generation_preview": string | null,"generation_run": string | null,"generation_started_at": string | null,"generation_status": string | null,"id": string,"level": string | null,"location_type": string | null,"must_have_skills": (string)[],"nice_to_have": (string)[],"problem_statement": string | null,"stack": (string)[],"status": Database["public"]['Enums']["role_status"],"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"deadline"?: string | null,"first_month_work"?: string | null,"generation_error"?: string | null,"generation_preview"?: string | null,"generation_run"?: string | null,"generation_started_at"?: string | null,"generation_status"?: string | null,"id"?: string,"level"?: string | null,"location_type"?: string | null,"must_have_skills"?: (string)[],"nice_to_have"?: (string)[],"problem_statement"?: string | null,"stack"?: (string)[],"status"?: Database["public"]['Enums']["role_status"],"title": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"deadline"?: string | null,"first_month_work"?: string | null,"generation_error"?: string | null,"generation_preview"?: string | null,"generation_run"?: string | null,"generation_started_at"?: string | null,"generation_status"?: string | null,"id"?: string,"level"?: string | null,"location_type"?: string | null,"must_have_skills"?: (string)[],"nice_to_have"?: (string)[],"problem_statement"?: string | null,"stack"?: (string)[],"status"?: Database["public"]['Enums']["role_status"],"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "roles_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"score_overrides": {
                  Row: {
                    "admin_id": string,"created_at": string,"field": string,"id": string,"new_value": number,"old_value": number | null,"reason": string,"submission_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_id": string,"created_at"?: string,"field": string,"id"?: string,"new_value": number,"old_value"?: number | null,"reason": string,"submission_id": string
                  }
                  Update: {
                    "admin_id"?: string,"created_at"?: string,"field"?: string,"id"?: string,"new_value"?: number,"old_value"?: number | null,"reason"?: string,"submission_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "score_overrides_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "score_overrides_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"screenings": {
                  Row: {
                    "code_scores": Json | null,"code_summary": string | null,"created_at": string,"id": string,"model": string | null,"probe_points": (string)[],"red_flags": (string)[],"repo_manifest": Json | null,"resume_fit": Json | null,"resume_redactions": number | null,"strengths": (string)[],"submission_id": string,"updated_at": string,"weaknesses": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "code_scores"?: Json | null,"code_summary"?: string | null,"created_at"?: string,"id"?: string,"model"?: string | null,"probe_points"?: (string)[],"red_flags"?: (string)[],"repo_manifest"?: Json | null,"resume_fit"?: Json | null,"resume_redactions"?: number | null,"strengths"?: (string)[],"submission_id": string,"updated_at"?: string,"weaknesses"?: (string)[]
                  }
                  Update: {
                    "code_scores"?: Json | null,"code_summary"?: string | null,"created_at"?: string,"id"?: string,"model"?: string | null,"probe_points"?: (string)[],"red_flags"?: (string)[],"repo_manifest"?: Json | null,"resume_fit"?: Json | null,"resume_redactions"?: number | null,"strengths"?: (string)[],"submission_id"?: string,"updated_at"?: string,"weaknesses"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "screenings_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"shortlist_decisions": {
                  Row: {
                    "decision": string | null,"intro_requested_at": string | null,"note": string,"role_id": string,"submission_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decision"?: string | null,"intro_requested_at"?: string | null,"note"?: string,"role_id": string,"submission_id": string,"updated_at"?: string
                  }
                  Update: {
                    "decision"?: string | null,"intro_requested_at"?: string | null,"note"?: string,"role_id"?: string,"submission_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shortlist_decisions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shortlist_decisions_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: true
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"shortlists": {
                  Row: {
                    "funnel": NonNullable<Json>,"generated_at": string,"id": string,"last_error": string | null,"model": string | null,"published": boolean,"published_at": string | null,"published_by": string | null,"ranking": NonNullable<Json>,"report_md": string | null,"role_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "funnel"?: NonNullable<Json>,"generated_at"?: string,"id"?: string,"last_error"?: string | null,"model"?: string | null,"published"?: boolean,"published_at"?: string | null,"published_by"?: string | null,"ranking"?: NonNullable<Json>,"report_md"?: string | null,"role_id": string,"version"?: number
                  }
                  Update: {
                    "funnel"?: NonNullable<Json>,"generated_at"?: string,"id"?: string,"last_error"?: string | null,"model"?: string | null,"published"?: boolean,"published_at"?: string | null,"published_by"?: string | null,"ranking"?: NonNullable<Json>,"report_md"?: string | null,"role_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "shortlists_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shortlists_role_id_fkey"
      columns: ["role_id"]
isOneToOne: true
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"submissions": {
                  Row: {
                    "builder_id": string,"challenge_id": string,"consent_at": string,"contact_consent": boolean,"created_at": string,"id": string,"notes": string | null,"repo_url": string,"resume_path": string | null,"status": Database["public"]['Enums']["submission_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "builder_id": string,"challenge_id": string,"consent_at": string,"contact_consent"?: boolean,"created_at"?: string,"id"?: string,"notes"?: string | null,"repo_url": string,"resume_path"?: string | null,"status"?: Database["public"]['Enums']["submission_status"]
                  }
                  Update: {
                    "builder_id"?: string,"challenge_id"?: string,"consent_at"?: string,"contact_consent"?: boolean,"created_at"?: string,"id"?: string,"notes"?: string | null,"repo_url"?: string,"resume_path"?: string | null,"status"?: Database["public"]['Enums']["submission_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "submissions_builder_id_fkey"
      columns: ["builder_id"]
isOneToOne: false
      referencedRelation: "builders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "submissions_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "append_interview_events":
{ Args: { "p_integrity"?: Json,"p_interview_id": string,"p_turns": Json }; Returns: number
                           },
"approve_challenge":
{ Args: { "p_challenge_id": string,"p_deadline"?: string }; Returns: {
              "ai_version": string | null,
"approved_at": string | null,
"brief_md": string,
"created_at": string,
"deliverables_md": string,
"id": string,
"interview_focus": (string)[],
"role_id": string,
"rubric": NonNullable<Json>,
"starter_notes_md": string,
"status": Database["public"]['Enums']["challenge_status"],
"time_limit_hours": number,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "challenges"
        isOneToOne: true
        isSetofReturn: false
      } },
"build_shortlist":
{ Args: { "p_role_id": string }; Returns: string
                           },
"cancel_invite":
{ Args: { "p_interview_id": string }; Returns: undefined
                           },
"challenge_open":
{ Args: { "p_challenge_id": string }; Returns: boolean
                           },
"claim_next_job":
{ Args: Record<PropertyKey, never>; Returns: {
              "attempts": number,
"batch_id": string | null,
"created_at": string,
"id": string,
"last_error": string | null,
"ref_id": string,
"role_id": string | null,
"run_after": string,
"started_at": string | null,
"status": Database["public"]['Enums']["job_status"],
"type": Database["public"]['Enums']["job_type"],
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "jobs"
        isOneToOne: false
        isSetofReturn: true
      } },
"close_role":
{ Args: { "p_role_id": string }; Returns: number
                           },
"company_can_see_submission":
{ Args: { "p_submission_id": string }; Returns: boolean
                           },
"company_is_public":
{ Args: { "p_company_id": string }; Returns: boolean
                           },
"create_guest_link":
{ Args: { "p_days"?: number,"p_interview_id": string }; Returns: string
                           },
"create_profile":
{ Args: { "p_full_name"?: string,"p_role": Database["public"]['Enums']["user_role"] }; Returns: {
              "created_at": string,
"email": string,
"full_name": string | null,
"id": string,
"role": Database["public"]['Enums']["user_role"]
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"effective_code_scores":
{ Args: { "p_submission_id": string }; Returns: Json
                           },
"effective_scores":
{ Args: { "p_submission_id": string }; Returns: Json
                           },
"enqueue_screening":
{ Args: { "p_role_id": string }; Returns: Json
                           },
"finish_expired_interviews":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"finish_interview":
{ Args: { "p_interview_id": string,"p_reason"?: string }; Returns: Database["public"]['Enums']["interview_status"]
                           },
"interview_flagged":
{ Args: { "p_submission_id": string }; Returns: boolean
                           },
"invite_to_interview":
{ Args: { "p_submission_id": string }; Returns: string
                           },
"invite_top":
{ Args: { "p_n": number,"p_role_id": string }; Returns: number
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_admin_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"is_privileged":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"my_feedback":
{ Args: Record<PropertyKey, never>; Returns: {
              "challenge_id": string,"improvement": string,"released_at": string,"strengths": (string)[],"submission_id": string
            }[]
                           },
"my_interviews":
{ Args: Record<PropertyKey, never>; Returns: {
              "challenge_id": string,"challenge_title": string,"company_name": string,"ended_at": string,"expires_at": string,"files": (string)[],"id": string,"mode": Database["public"]['Enums']["interview_mode"],"planned_questions": number,"question_number": number,"ready": boolean,"repo_sha": string,"repo_url": string,"started_at": string,"status": Database["public"]['Enums']["interview_status"],"submission_id": string,"turn_seq": number
            }[]
                           },
"override_score":
{ Args: { "p_field": string,"p_reason": string,"p_submission_id": string,"p_value": number }; Returns: {
              "admin_id": string,
"created_at": string,
"field": string,
"id": string,
"new_value": number,
"old_value": number | null,
"reason": string,
"submission_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "score_overrides"
        isOneToOne: true
        isSetofReturn: false
      } },
"owns_company":
{ Args: { "p_company_id": string }; Returns: boolean
                           },
"owns_interview":
{ Args: { "p_interview_id": string }; Returns: boolean
                           },
"owns_role":
{ Args: { "p_role_id": string }; Returns: boolean
                           },
"owns_submission":
{ Args: { "p_submission_id": string }; Returns: boolean
                           },
"public_challenge":
{ Args: { "p_id": string }; Returns: {
              "brief_md": string,"company_about": string,"company_name": string,"company_website": string,"deadline": string,"deliverables_md": string,"id": string,"is_open": boolean,"level": string,"location_type": string,"must_have_skills": (string)[],"nice_to_have": (string)[],"role_title": string,"stack": (string)[],"starter_notes_md": string,"time_limit_hours": number,"title": string
            }[]
                           },
"public_challenges":
{ Args: Record<PropertyKey, never>; Returns: {
              "approved_at": string,"company_name": string,"deadline": string,"id": string,"level": string,"location_type": string,"must_have_skills": (string)[],"role_title": string,"stack": (string)[],"time_limit_hours": number,"title": string
            }[]
                           },
"publish_shortlist":
{ Args: { "p_role_id": string }; Returns: number
                           },
"replan_interview":
{ Args: { "p_interview_id": string }; Returns: undefined
                           },
"report_in_progress":
{ Args: { "p_role_id": string }; Returns: boolean
                           },
"request_intro":
{ Args: { "p_submission_id": string }; Returns: Json
                           },
"rescore_interview":
{ Args: { "p_interview_id": string }; Returns: undefined
                           },
"rescreen_submission":
{ Args: { "p_submission_id": string }; Returns: Json
                           },
"reveal_question":
{ Args: { "p_interview_id": string,"p_number": number }; Returns: Json
                           },
"revoke_guest_links":
{ Args: { "p_interview_id": string }; Returns: number
                           },
"role_funnel":
{ Args: { "p_role_id": string }; Returns: Json
                           },
"role_interviews":
{ Args: { "p_role_id": string }; Returns: {
              "answers": number,"created_at": string,"ended_at": string,"id": string,"last_error": string,"mode": Database["public"]['Enums']["interview_mode"],"ready": boolean,"scores": Json,"started_at": string,"status": Database["public"]['Enums']["interview_status"],"submission_id": string
            }[]
                           },
"role_is_live":
{ Args: { "p_role_id": string }; Returns: boolean
                           },
"role_is_public":
{ Args: { "p_role_id": string }; Returns: boolean
                           },
"role_published":
{ Args: { "p_role_id": string }; Returns: boolean
                           },
"save_decision":
{ Args: { "p_decision": string,"p_note": string,"p_submission_id": string }; Returns: undefined
                           },
"screened_status":
{ Args: { "p_submission_id": string }; Returns: Database["public"]['Enums']["submission_status"]
                           },
"screening_progress":
{ Args: { "p_role_id": string }; Returns: Json
                           },
"settle_interview":
{ Args: { "p_interview_id": string,"p_reason": string }; Returns: Database["public"]['Enums']["interview_status"]
                           },
"shortlist_room":
{ Args: { "p_role_id": string }; Returns: {
              "decision": string,"email": string,"intro_requested_at": string,"note": string,"submission_id": string
            }[]
                           },
"start_interview":
{ Args: { "p_consent": boolean,"p_interview_id": string,"p_mode": Database["public"]['Enums']["interview_mode"] }; Returns: undefined
                           },
"submission_role_id":
{ Args: { "p_submission_id": string }; Returns: string
                           },
"unpublish_shortlist":
{ Args: { "p_role_id": string }; Returns: undefined
                           },
"wake_worker":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           }
          }
          Enums: {
            "challenge_status": "draft"|"approved","interview_mode": "voice"|"text","interview_status": "scheduled"|"in_progress"|"completed"|"abandoned","job_status": "queued"|"running"|"done"|"failed","job_type": "screen"|"score_interview"|"build_report"|"plan_interview"|"write_feedback","role_status": "draft"|"challenge_ready"|"live"|"screening"|"interviewing"|"shortlisted"|"closed","submission_status": "submitted"|"screening"|"screened"|"invited"|"interviewed"|"shortlisted"|"rejected"|"flagged","user_role": "company"|"builder"|"admin"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "challenge_status": ["draft", "approved"],"interview_mode": ["voice", "text"],"interview_status": ["scheduled", "in_progress", "completed", "abandoned"],"job_status": ["queued", "running", "done", "failed"],"job_type": ["screen", "score_interview", "build_report", "plan_interview", "write_feedback"],"role_status": ["draft", "challenge_ready", "live", "screening", "interviewing", "shortlisted", "closed"],"submission_status": ["submitted", "screening", "screened", "invited", "interviewed", "shortlisted", "rejected", "flagged"],"user_role": ["company", "builder", "admin"]
          }
        }
} as const
