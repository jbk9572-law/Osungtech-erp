export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          username: string | null;
          email: string | null;
          role: "admin" | "manager" | "staff";
          is_demo: boolean;
          tenant_id: string;
          created_at: string;
          department_id: string | null;
          position_title: string | null;
          signature_image_url: string | null;
          hire_date: string | null;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          username?: string | null;
          email?: string | null;
          role?: "admin" | "manager" | "staff";
          is_demo?: boolean;
          tenant_id?: string;
          created_at?: string;
          department_id?: string | null;
          position_title?: string | null;
          signature_image_url?: string | null;
          hire_date?: string | null;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          username?: string | null;
          email?: string | null;
          role?: "admin" | "manager" | "staff";
          tenant_id?: string;
          is_demo?: boolean;
          created_at?: string;
          department_id?: string | null;
          position_title?: string | null;
          signature_image_url?: string | null;
          hire_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      departments: {
        Row: {
          id: string;
          name: string;
          parent_department_id: string | null;
          sort_order: number;
          created_at: string;
          tenant_id: string;
          is_demo: boolean;
        };
        Insert: {
          id?: string;
          name: string;
          parent_department_id?: string | null;
          sort_order?: number;
          created_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Update: {
          id?: string;
          name?: string;
          parent_department_id?: string | null;
          sort_order?: number;
          created_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "departments_parent_department_id_fkey";
            columns: ["parent_department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      department_page_access: {
        Row: {
          id: string;
          tenant_id: string;
          page_key: string;
          department_id: string;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          page_key: string;
          department_id: string;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          page_key?: string;
          department_id?: string;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_page_access_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      suppliers: {
        Row: {
          id: string;
          name: string;
          supplier_code: string;
          business_number: string | null;
          representative_name: string | null;
          contact_name: string | null;
          email: string | null;
          phone: string | null;
          address: string | null;
          notes: string | null;
          payment_terms: string | null;
          purchase_export_template: "generic" | "standard_ledger" | "leaders_special" | "wote_ledger";
          purchase_price_basis: "box" | "quantity";
          business_type: string | null;
          business_item: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          supplier_code?: string;
          business_number?: string | null;
          representative_name?: string | null;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          payment_terms?: string | null;
          purchase_export_template?: "generic" | "standard_ledger" | "leaders_special" | "wote_ledger";
          purchase_price_basis?: "box" | "quantity";
          business_type?: string | null;
          business_item?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          supplier_code?: string;
          business_number?: string | null;
          representative_name?: string | null;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          payment_terms?: string | null;
          purchase_export_template?: "generic" | "standard_ledger" | "leaders_special" | "wote_ledger";
          purchase_price_basis?: "box" | "quantity";
          business_type?: string | null;
          business_item?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      supplier_payments: {
        Row: {
          id: string;
          supplier_id: string;
          paid_at: string;
          amount: number;
          method: string | null;
          memo: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          supplier_id: string;
          paid_at: string;
          amount: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          supplier_id?: string;
          paid_at?: string;
          amount?: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      warehouses: {
        Row: {
          id: string;
          name: string;
          location: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          location?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          location?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          sku: string;
          name: string;
          description: string | null;
          category_id: string | null;
          supplier_id: string | null;
          spec: string | null;
          unit: string;
          base_package_qty: number | null;
          package_type: string | null;
          price: number;
          cost: number;
          reorder_point: number;
          is_active: boolean;
          label_direction: string;
          created_at: string;
          updated_at: string;
          tenant_id: string;
          is_demo: boolean;
          parent_product_id: string | null;
        };
        Insert: {
          id?: string;
          sku: string;
          name: string;
          description?: string | null;
          category_id?: string | null;
          supplier_id?: string | null;
          spec?: string | null;
          unit?: string;
          base_package_qty?: number | null;
          package_type?: string | null;
          price?: number;
          cost?: number;
          reorder_point?: number;
          is_active?: boolean;
          label_direction?: string;
          created_at?: string;
          updated_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
          parent_product_id?: string | null;
        };
        Update: {
          id?: string;
          sku?: string;
          name?: string;
          description?: string | null;
          category_id?: string | null;
          supplier_id?: string | null;
          spec?: string | null;
          unit?: string;
          base_package_qty?: number | null;
          package_type?: string | null;
          price?: number;
          cost?: number;
          reorder_point?: number;
          is_active?: boolean;
          label_direction?: string;
          created_at?: string;
          updated_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
          parent_product_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_parent_product_id_fkey";
            columns: ["parent_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      product_package_qty_history: {
        Row: {
          id: string;
          product_id: string;
          base_package_qty: number;
          changed_by: string | null;
          changed_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          base_package_qty: number;
          changed_by?: string | null;
          changed_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          base_package_qty?: number;
          changed_by?: string | null;
          changed_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_package_qty_history_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      attendance_records: {
        Row: {
          id: string;
          user_id: string;
          work_date: string;
          clock_in_at: string | null;
          clock_out_at: string | null;
          clock_in_lat: number | null;
          clock_in_lng: number | null;
          clock_in_accuracy_m: number | null;
          clock_out_lat: number | null;
          clock_out_lng: number | null;
          clock_out_accuracy_m: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          work_date?: string;
          clock_in_at?: string | null;
          clock_out_at?: string | null;
          clock_in_lat?: number | null;
          clock_in_lng?: number | null;
          clock_in_accuracy_m?: number | null;
          clock_out_lat?: number | null;
          clock_out_lng?: number | null;
          clock_out_accuracy_m?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          work_date?: string;
          clock_in_at?: string | null;
          clock_out_at?: string | null;
          clock_in_lat?: number | null;
          clock_in_lng?: number | null;
          clock_in_accuracy_m?: number | null;
          clock_out_lat?: number | null;
          clock_out_lng?: number | null;
          clock_out_accuracy_m?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendance_records_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      attendance_correction_requests: {
        Row: {
          id: string;
          user_id: string;
          work_date: string;
          requested_clock_in_at: string | null;
          requested_clock_out_at: string | null;
          reason: string;
          status: string;
          approval_document_id: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          work_date: string;
          requested_clock_in_at?: string | null;
          requested_clock_out_at?: string | null;
          reason: string;
          status?: string;
          approval_document_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          work_date?: string;
          requested_clock_in_at?: string | null;
          requested_clock_out_at?: string | null;
          reason?: string;
          status?: string;
          approval_document_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "attendance_correction_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendance_correction_requests_approval_document_id_fkey";
            columns: ["approval_document_id"];
            isOneToOne: false;
            referencedRelation: "approval_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      leave_requests: {
        Row: {
          id: string;
          user_id: string;
          start_date: string;
          end_date: string;
          days: number;
          leave_unit: string;
          reason: string | null;
          status: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          approval_document_id: string | null;
          tenant_id: string;
          is_demo: boolean;
        };
        Insert: {
          id?: string;
          user_id: string;
          start_date: string;
          end_date: string;
          days: number;
          leave_unit?: string;
          reason?: string | null;
          status?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          approval_document_id?: string | null;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Update: {
          id?: string;
          user_id?: string;
          start_date?: string;
          end_date?: string;
          days?: number;
          leave_unit?: string;
          reason?: string | null;
          status?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          tenant_id?: string;
          is_demo?: boolean;
          approval_document_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "leave_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leave_requests_approval_document_id_fkey";
            columns: ["approval_document_id"];
            isOneToOne: false;
            referencedRelation: "approval_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      leave_balances: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          year: number;
          total_days: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          year: number;
          total_days?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          year?: number;
          total_days?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leave_balances_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      leave_grants: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          year: number;
          days: number;
          reason: string;
          granted_by: string;
          granted_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          year: number;
          days: number;
          reason: string;
          granted_by: string;
          granted_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          year?: number;
          days?: number;
          reason?: string;
          granted_by?: string;
          granted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leave_grants_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leave_grants_granted_by_fkey";
            columns: ["granted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      leave_promotion_notices: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          year: number;
          stage: number;
          remaining_days: number;
          sent_by: string | null;
          sent_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          year: number;
          stage: number;
          remaining_days: number;
          sent_by?: string | null;
          sent_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          year?: number;
          stage?: number;
          remaining_days?: number;
          sent_by?: string | null;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leave_promotion_notices_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leave_promotion_notices_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_rate_settings: {
        Row: {
          id: string;
          year: number;
          min_wage_hourly: number;
          national_pension_rate: number;
          health_insurance_rate: number;
          long_term_care_rate: number;
          employment_insurance_rate: number;
          source_note: string | null;
          last_confirmed_at: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: string;
          year: number;
          min_wage_hourly?: number;
          national_pension_rate?: number;
          health_insurance_rate?: number;
          long_term_care_rate?: number;
          employment_insurance_rate?: number;
          source_note?: string | null;
          last_confirmed_at?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: string;
          year?: number;
          min_wage_hourly?: number;
          national_pension_rate?: number;
          health_insurance_rate?: number;
          long_term_care_rate?: number;
          employment_insurance_rate?: number;
          source_note?: string | null;
          last_confirmed_at?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_rate_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      employee_pay_settings: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          monthly_base_pay: number;
          dependents_count: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          monthly_base_pay?: number;
          dependents_count?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          monthly_base_pay?: number;
          dependents_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "employee_pay_settings_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payslips: {
        Row: {
          id: string;
          user_id: string;
          pay_month: string;
          base_pay: number;
          gross_pay: number;
          pension_deduction: number;
          health_deduction: number;
          long_term_care_deduction: number;
          employment_deduction: number;
          total_deduction: number;
          net_pay: number;
          rate_year: number;
          status: string;
          created_at: string;
          confirmed_at: string | null;
          confirmed_by: string | null;
          bonus_performance: number;
          bonus_special: number;
          annual_leave_total: number | null;
          annual_leave_used: number | null;
          income_tax_deduction: number;
          local_income_tax_deduction: number;
        };
        Insert: {
          id?: string;
          user_id: string;
          pay_month: string;
          base_pay?: number;
          gross_pay?: number;
          pension_deduction?: number;
          health_deduction?: number;
          long_term_care_deduction?: number;
          employment_deduction?: number;
          total_deduction?: number;
          net_pay?: number;
          rate_year: number;
          status?: string;
          created_at?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          bonus_performance?: number;
          bonus_special?: number;
          annual_leave_total?: number | null;
          annual_leave_used?: number | null;
          income_tax_deduction?: number;
          local_income_tax_deduction?: number;
        };
        Update: {
          id?: string;
          user_id?: string;
          pay_month?: string;
          base_pay?: number;
          gross_pay?: number;
          pension_deduction?: number;
          health_deduction?: number;
          long_term_care_deduction?: number;
          employment_deduction?: number;
          total_deduction?: number;
          net_pay?: number;
          rate_year?: number;
          status?: string;
          created_at?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          bonus_performance?: number;
          bonus_special?: number;
          annual_leave_total?: number | null;
          annual_leave_used?: number | null;
          income_tax_deduction?: number;
          local_income_tax_deduction?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payslips_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      withholding_tax_brackets: {
        Row: {
          id: string;
          salary_from: number;
          salary_to: number | null;
          dependents_1: number;
          dependents_2: number;
          dependents_3: number;
          dependents_4: number;
          dependents_5: number;
          dependents_6: number;
          dependents_7: number;
          dependents_8: number;
          dependents_9: number;
          dependents_10: number;
          dependents_11: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: string;
          salary_from: number;
          salary_to?: number | null;
          dependents_1?: number;
          dependents_2?: number;
          dependents_3?: number;
          dependents_4?: number;
          dependents_5?: number;
          dependents_6?: number;
          dependents_7?: number;
          dependents_8?: number;
          dependents_9?: number;
          dependents_10?: number;
          dependents_11?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: string;
          salary_from?: number;
          salary_to?: number | null;
          dependents_1?: number;
          dependents_2?: number;
          dependents_3?: number;
          dependents_4?: number;
          dependents_5?: number;
          dependents_6?: number;
          dependents_7?: number;
          dependents_8?: number;
          dependents_9?: number;
          dependents_10?: number;
          dependents_11?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "withholding_tax_brackets_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      document_templates: {
        Row: {
          id: string;
          category: string;
          name: string;
          body: string;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category?: string;
          name: string;
          body?: string;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          category?: string;
          name?: string;
          body?: string;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_templates_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      document_instances: {
        Row: {
          id: string;
          template_id: string | null;
          category: string;
          title: string;
          subject_user_id: string | null;
          field_values: Json;
          rendered_body: string;
          status: string;
          created_by: string | null;
          created_at: string;
          issued_at: string | null;
        };
        Insert: {
          id?: string;
          template_id?: string | null;
          category?: string;
          title: string;
          subject_user_id?: string | null;
          field_values?: Json;
          rendered_body?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          issued_at?: string | null;
        };
        Update: {
          id?: string;
          template_id?: string | null;
          category?: string;
          title?: string;
          subject_user_id?: string | null;
          field_values?: Json;
          rendered_body?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          issued_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "document_instances_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "document_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_instances_subject_user_id_fkey";
            columns: ["subject_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_instances_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      official_documents: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          template_id: string | null;
          title: string;
          body: string;
          status: string;
          doc_no: number | null;
          doc_no_year: number | null;
          disclosure: string;
          disclosure_reason: string | null;
          visibility_scope: string;
          retention: string;
          effective_date: string | null;
          internal_only: boolean;
          approval_document_id: string | null;
          created_by: string | null;
          created_at: string;
          sent_at: string | null;
          closed_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          template_id?: string | null;
          title: string;
          body?: string;
          status?: string;
          doc_no?: number | null;
          doc_no_year?: number | null;
          disclosure?: string;
          disclosure_reason?: string | null;
          visibility_scope?: string;
          retention?: string;
          effective_date?: string | null;
          internal_only?: boolean;
          approval_document_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          sent_at?: string | null;
          closed_at?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          template_id?: string | null;
          title?: string;
          body?: string;
          status?: string;
          doc_no?: number | null;
          doc_no_year?: number | null;
          disclosure?: string;
          disclosure_reason?: string | null;
          visibility_scope?: string;
          retention?: string;
          effective_date?: string | null;
          internal_only?: boolean;
          approval_document_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          sent_at?: string | null;
          closed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "official_documents_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "document_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "official_documents_approval_document_id_fkey";
            columns: ["approval_document_id"];
            isOneToOne: false;
            referencedRelation: "approval_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "official_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      official_document_recipients: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          official_document_id: string;
          kind: string;
          name: string;
          email: string | null;
          user_id: string | null;
          status: string;
          bounce_reason: string | null;
          sent_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          official_document_id: string;
          kind: string;
          name: string;
          email?: string | null;
          user_id?: string | null;
          status?: string;
          bounce_reason?: string | null;
          sent_at?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          official_document_id?: string;
          kind?: string;
          name?: string;
          email?: string | null;
          user_id?: string | null;
          status?: string;
          bounce_reason?: string | null;
          sent_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "official_document_recipients_official_document_id_fkey";
            columns: ["official_document_id"];
            isOneToOne: false;
            referencedRelation: "official_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "official_document_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      tenants: {
        Row: {
          id: string;
          name: string;
          slug: string;
          created_at: string;
          disabled_features: string[];
          closing_date: string | null;
          disabled_at: string | null;
          plan: string;
          plan_key: string | null;
          plan_started_at: string | null;
          plan_expires_at: string | null;
          points_balance: number;
          contact_email: string | null;
          db_quota_bytes: number;
          file_quota_bytes: number;
          monthly_tax_invoice_quota: number;
          monthly_fax_quota: number;
          vendor_limit: number;
          monthly_email_quota: number;
          monthly_alimtalk_quota: number;
          custom_domain_mail: boolean;
          is_platform_operator: boolean;
          is_sandbox: boolean;
          theme: string;
          stock_timeline_policy: string;
          allow_negative_stock: boolean;
          allowed_invoice_forms: string[] | null;
          industry: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          created_at?: string;
          disabled_features?: string[];
          closing_date?: string | null;
          disabled_at?: string | null;
          plan?: string;
          plan_key?: string | null;
          plan_started_at?: string | null;
          plan_expires_at?: string | null;
          points_balance?: number;
          contact_email?: string | null;
          db_quota_bytes?: number;
          file_quota_bytes?: number;
          monthly_tax_invoice_quota?: number;
          monthly_fax_quota?: number;
          vendor_limit?: number;
          monthly_email_quota?: number;
          monthly_alimtalk_quota?: number;
          custom_domain_mail?: boolean;
          is_platform_operator?: boolean;
          is_sandbox?: boolean;
          theme?: string;
          stock_timeline_policy?: string;
          allow_negative_stock?: boolean;
          allowed_invoice_forms?: string[] | null;
          industry?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          created_at?: string;
          disabled_features?: string[];
          closing_date?: string | null;
          disabled_at?: string | null;
          plan?: string;
          plan_key?: string | null;
          plan_started_at?: string | null;
          plan_expires_at?: string | null;
          points_balance?: number;
          contact_email?: string | null;
          db_quota_bytes?: number;
          file_quota_bytes?: number;
          monthly_tax_invoice_quota?: number;
          monthly_fax_quota?: number;
          vendor_limit?: number;
          monthly_email_quota?: number;
          monthly_alimtalk_quota?: number;
          custom_domain_mail?: boolean;
          is_platform_operator?: boolean;
          is_sandbox?: boolean;
          theme?: string;
          stock_timeline_policy?: string;
          allow_negative_stock?: boolean;
          allowed_invoice_forms?: string[] | null;
          industry?: string | null;
        };
        Relationships: [];
      };
      tenant_monthly_usage: {
        Row: {
          tenant_id: string;
          year_month: string;
          email_sent_count: number;
          fax_sent_count: number;
          invoice_issued_count: number;
          alimtalk_sent_count: number;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          year_month: string;
          email_sent_count?: number;
          fax_sent_count?: number;
          invoice_issued_count?: number;
          alimtalk_sent_count?: number;
          updated_at?: string;
        };
        Update: {
          tenant_id?: string;
          year_month?: string;
          email_sent_count?: number;
          fax_sent_count?: number;
          invoice_issued_count?: number;
          alimtalk_sent_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      tenant_usage: {
        Row: {
          tenant_id: string;
          db_bytes_used: number;
          file_bytes_used: number;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          db_bytes_used?: number;
          file_bytes_used?: number;
          updated_at?: string;
        };
        Update: {
          tenant_id?: string;
          db_bytes_used?: number;
          file_bytes_used?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_r2_ops_usage: {
        Row: {
          year_month: string;
          class_a_count: number;
          updated_at: string;
        };
        Insert: {
          year_month: string;
          class_a_count?: number;
          updated_at?: string;
        };
        Update: {
          year_month?: string;
          class_a_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      signup_attempts: {
        Row: {
          id: number;
          ip: string;
          created_at: string;
        };
        Insert: {
          id?: number;
          ip: string;
          created_at?: string;
        };
        Update: {
          id?: number;
          ip?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_admins: {
        Row: {
          user_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_settings: {
        Row: {
          id: boolean;
          default_plan: string;
          default_disabled_features: string[];
          maintenance_mode: boolean;
          maintenance_message: string | null;
          updated_at: string;
        };
        Insert: {
          id?: boolean;
          default_plan?: string;
          default_disabled_features?: string[];
          maintenance_mode?: boolean;
          maintenance_message?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: boolean;
          default_plan?: string;
          default_disabled_features?: string[];
          maintenance_mode?: boolean;
          maintenance_message?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_announcements: {
        Row: {
          id: string;
          title: string;
          content: string | null;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          content?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          content?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_plans: {
        Row: {
          id: string;
          plan_key: string;
          name: string;
          monthly_price: number;
          description: string | null;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          included_db_mb: number | null;
          included_file_gb: number | null;
          included_vendor_limit: number | null;
          included_email_quota: number | null;
          included_fax_quota: number | null;
          included_invoice_quota: number | null;
          included_alimtalk_quota: number | null;
        };
        Insert: {
          id?: string;
          plan_key: string;
          name: string;
          monthly_price?: number;
          description?: string | null;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          included_db_mb?: number | null;
          included_file_gb?: number | null;
          included_vendor_limit?: number | null;
          included_email_quota?: number | null;
          included_fax_quota?: number | null;
          included_invoice_quota?: number | null;
          included_alimtalk_quota?: number | null;
        };
        Update: {
          id?: string;
          plan_key?: string;
          name?: string;
          monthly_price?: number;
          description?: string | null;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          included_db_mb?: number | null;
          included_file_gb?: number | null;
          included_vendor_limit?: number | null;
          included_email_quota?: number | null;
          included_fax_quota?: number | null;
          included_invoice_quota?: number | null;
          included_alimtalk_quota?: number | null;
        };
        Relationships: [];
      };
      add_on_products: {
        Row: {
          id: string;
          key: string;
          name: string;
          kind: string;
          capacity: number;
          monthly_price: number;
          is_active: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          key: string;
          name: string;
          kind: string;
          capacity: number;
          monthly_price?: number;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          name?: string;
          kind?: string;
          capacity?: number;
          monthly_price?: number;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      tenant_addon_subscriptions: {
        Row: {
          tenant_id: string;
          add_on_product_id: string;
          quantity: number;
          attached_at: string;
        };
        Insert: {
          tenant_id: string;
          add_on_product_id: string;
          quantity?: number;
          attached_at?: string;
        };
        Update: {
          tenant_id?: string;
          add_on_product_id?: string;
          quantity?: number;
          attached_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tenant_addon_subscriptions_add_on_product_id_fkey";
            columns: ["add_on_product_id"];
            isOneToOne: false;
            referencedRelation: "add_on_products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tenant_addon_subscriptions_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      point_transactions: {
        Row: {
          id: string;
          tenant_id: string;
          delta: number;
          action_type: string | null;
          reason: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          delta: number;
          action_type?: string | null;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          delta?: number;
          action_type?: string | null;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "point_transactions_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      tenant_members: {
        Row: {
          id: string;
          tenant_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tenant_members_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      approval_documents: {
        Row: {
          id: string;
          title: string;
          content: string;
          status: string;
          created_by: string | null;
          created_at: string;
          decided_at: string | null;
          recalled_at: string | null;
          draft_approver_ids: string[];
          draft_reference_ids: string[];
          source_type: string | null;
          source_id: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          content?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          recalled_at?: string | null;
          draft_approver_ids?: string[];
          draft_reference_ids?: string[];
          source_type?: string | null;
          source_id?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          content?: string;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          recalled_at?: string | null;
          draft_approver_ids?: string[];
          draft_reference_ids?: string[];
          source_type?: string | null;
          source_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "approval_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      approval_steps: {
        Row: {
          id: string;
          document_id: string;
          step_order: number | null;
          approver_id: string;
          status: string;
          role: string;
          comment: string | null;
          decided_at: string | null;
          decided_by: string | null;
        };
        Insert: {
          id?: string;
          document_id: string;
          step_order?: number | null;
          approver_id: string;
          status?: string;
          role?: string;
          comment?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Update: {
          id?: string;
          document_id?: string;
          step_order?: number | null;
          approver_id?: string;
          status?: string;
          role?: string;
          comment?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "approval_steps_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "approval_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "approval_steps_approver_id_fkey";
            columns: ["approver_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "approval_steps_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      approval_delegations: {
        Row: {
          id: string;
          delegator_id: string;
          delegate_id: string;
          start_date: string;
          end_date: string;
          reason: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          delegator_id: string;
          delegate_id: string;
          start_date: string;
          end_date: string;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          delegator_id?: string;
          delegate_id?: string;
          start_date?: string;
          end_date?: string;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "approval_delegations_delegator_id_fkey";
            columns: ["delegator_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "approval_delegations_delegate_id_fkey";
            columns: ["delegate_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      approval_line_presets: {
        Row: {
          id: string;
          name: string;
          approver_ids: string[];
          reference_ids: string[];
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          approver_ids?: string[];
          reference_ids?: string[];
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          approver_ids?: string[];
          reference_ids?: string[];
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "approval_line_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      approval_matrix_rules: {
        Row: {
          id: string;
          template_id: string;
          preset_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          template_id: string;
          preset_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          template_id?: string;
          preset_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "approval_matrix_rules_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: true;
            referencedRelation: "document_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "approval_matrix_rules_preset_id_fkey";
            columns: ["preset_id"];
            isOneToOne: false;
            referencedRelation: "approval_line_presets";
            referencedColumns: ["id"];
          },
        ];
      };
      bom_items: {
        Row: {
          id: string;
          parent_product_id: string;
          component_product_id: string;
          quantity_per_unit: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          parent_product_id: string;
          component_product_id: string;
          quantity_per_unit: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          parent_product_id?: string;
          component_product_id?: string;
          quantity_per_unit?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bom_items_parent_product_id_fkey";
            columns: ["parent_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bom_items_component_product_id_fkey";
            columns: ["component_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      work_orders: {
        Row: {
          id: string;
          product_id: string;
          warehouse_id: string;
          quantity: number;
          order_date: string;
          memo: string | null;
          doc_no: number;
          created_by: string | null;
          created_at: string;
          status: "pending" | "material_issued" | "completed" | "cancelled";
          material_issued_at: string | null;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          product_id: string;
          warehouse_id: string;
          quantity: number;
          order_date: string;
          memo?: string | null;
          doc_no?: number;
          created_by?: string | null;
          created_at?: string;
          status?: "pending" | "material_issued" | "completed" | "cancelled";
          material_issued_at?: string | null;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          product_id?: string;
          warehouse_id?: string;
          quantity?: number;
          order_date?: string;
          memo?: string | null;
          doc_no?: number;
          created_by?: string | null;
          created_at?: string;
          status?: "pending" | "material_issued" | "completed" | "cancelled";
          material_issued_at?: string | null;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_orders_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_orders_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      production_processes: {
        Row: { id: string; name: string; sort_order: number; created_at: string };
        Insert: { id?: string; name: string; sort_order?: number; created_at?: string };
        Update: { id?: string; name?: string; sort_order?: number; created_at?: string };
        Relationships: [];
      };
      product_process_routes: {
        Row: { id: string; product_id: string; process_id: string; sort_order: number; created_at: string };
        Insert: { id?: string; product_id: string; process_id: string; sort_order?: number; created_at?: string };
        Update: { id?: string; product_id?: string; process_id?: string; sort_order?: number; created_at?: string };
        Relationships: [
          {
            foreignKeyName: "product_process_routes_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_process_routes_process_id_fkey";
            columns: ["process_id"];
            isOneToOne: false;
            referencedRelation: "production_processes";
            referencedColumns: ["id"];
          },
        ];
      };
      work_order_process_steps: {
        Row: {
          id: string;
          work_order_id: string;
          process_id: string;
          process_name: string;
          sort_order: number;
          status: "pending" | "received" | "in_progress" | "done" | "shipped" | "returned";
          assignee_kind: "internal" | "subcontractor";
          subcontractor_id: string | null;
          received_at: string | null;
          started_at: string | null;
          completed_at: string | null;
          shipped_at: string | null;
          defect_hold: boolean;
          defect_quantity: number;
          unit_cost: number | null;
          returned_quantity: number;
          note: string | null;
        };
        Insert: {
          id?: string;
          work_order_id: string;
          process_id: string;
          process_name: string;
          sort_order?: number;
          status?: "pending" | "received" | "in_progress" | "done" | "shipped" | "returned";
          assignee_kind?: "internal" | "subcontractor";
          subcontractor_id?: string | null;
          received_at?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          shipped_at?: string | null;
          defect_hold?: boolean;
          defect_quantity?: number;
          unit_cost?: number | null;
          returned_quantity?: number;
          note?: string | null;
        };
        Update: {
          id?: string;
          work_order_id?: string;
          process_id?: string;
          process_name?: string;
          sort_order?: number;
          status?: "pending" | "received" | "in_progress" | "done" | "shipped" | "returned";
          assignee_kind?: "internal" | "subcontractor";
          subcontractor_id?: string | null;
          received_at?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          shipped_at?: string | null;
          defect_hold?: boolean;
          defect_quantity?: number;
          unit_cost?: number | null;
          returned_quantity?: number;
          note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_order_process_steps_work_order_id_fkey";
            columns: ["work_order_id"];
            isOneToOne: false;
            referencedRelation: "work_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_order_process_steps_subcontractor_id_fkey";
            columns: ["subcontractor_id"];
            isOneToOne: false;
            referencedRelation: "subcontractors";
            referencedColumns: ["id"];
          },
        ];
      };
      work_order_step_defects: {
        Row: {
          id: string;
          step_id: string;
          defect_type: "receiving" | "work";
          quantity: number;
          note: string | null;
          reported_by: string;
          reported_by_label: string;
          created_at: string;
          resolved_at: string | null;
          resolved_by: string | null;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          step_id: string;
          defect_type: "receiving" | "work";
          quantity: number;
          note?: string | null;
          reported_by: string;
          reported_by_label: string;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          step_id?: string;
          defect_type?: "receiving" | "work";
          quantity?: number;
          note?: string | null;
          reported_by?: string;
          reported_by_label?: string;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_order_step_defects_step_id_fkey";
            columns: ["step_id"];
            isOneToOne: false;
            referencedRelation: "work_order_process_steps";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_portal_accounts: {
        Row: {
          id: string;
          user_id: string;
          kind: "customer" | "subcontractor";
          customer_id: string | null;
          subcontractor_id: string | null;
          username: string;
          email: string | null;
          disabled: boolean;
          created_by: string | null;
          created_at: string;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind?: "customer" | "subcontractor";
          customer_id?: string | null;
          subcontractor_id?: string | null;
          username: string;
          email?: string | null;
          disabled?: boolean;
          created_by?: string | null;
          created_at?: string;
          tenant_id: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: "customer" | "subcontractor";
          customer_id?: string | null;
          subcontractor_id?: string | null;
          username?: string;
          email?: string | null;
          disabled?: boolean;
          created_by?: string | null;
          created_at?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_portal_accounts_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_portal_accounts_subcontractor_id_fkey";
            columns: ["subcontractor_id"];
            isOneToOne: false;
            referencedRelation: "subcontractors";
            referencedColumns: ["id"];
          },
        ];
      };
      subcontractors: {
        Row: {
          id: string;
          name: string;
          contact_name: string | null;
          phone: string | null;
          memo: string | null;
          default_unit_cost: number | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          name: string;
          contact_name?: string | null;
          phone?: string | null;
          memo?: string | null;
          default_unit_cost?: number | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          name?: string;
          contact_name?: string | null;
          phone?: string | null;
          memo?: string | null;
          default_unit_cost?: number | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [];
      };
      subcontractor_inventory: {
        Row: {
          id: string;
          subcontractor_id: string;
          product_id: string;
          quantity: number;
          updated_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          subcontractor_id: string;
          product_id: string;
          quantity?: number;
          updated_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          subcontractor_id?: string;
          product_id?: string;
          quantity?: number;
          updated_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subcontractor_inventory_subcontractor_id_fkey";
            columns: ["subcontractor_id"];
            isOneToOne: false;
            referencedRelation: "subcontractors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subcontractor_inventory_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      subcontractor_inventory_transactions: {
        Row: {
          id: string;
          subcontractor_id: string;
          product_id: string;
          type: "issued" | "consumed" | "returned" | "adjustment";
          quantity: number;
          work_order_id: string | null;
          reference: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          subcontractor_id: string;
          product_id: string;
          type: "issued" | "consumed" | "returned" | "adjustment";
          quantity: number;
          work_order_id?: string | null;
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          subcontractor_id?: string;
          product_id?: string;
          type?: "issued" | "consumed" | "returned" | "adjustment";
          quantity?: number;
          work_order_id?: string | null;
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subcontractor_inventory_transactions_subcontractor_id_fkey";
            columns: ["subcontractor_id"];
            isOneToOne: false;
            referencedRelation: "subcontractors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subcontractor_inventory_transactions_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subcontractor_inventory_transactions_work_order_id_fkey";
            columns: ["work_order_id"];
            isOneToOne: false;
            referencedRelation: "work_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      subcontractor_payments: {
        Row: {
          id: string;
          subcontractor_id: string;
          paid_at: string;
          amount: number;
          method: string | null;
          memo: string | null;
          created_by: string | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          subcontractor_id: string;
          paid_at: string;
          amount: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          subcontractor_id?: string;
          paid_at?: string;
          amount?: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subcontractor_payments_subcontractor_id_fkey";
            columns: ["subcontractor_id"];
            isOneToOne: false;
            referencedRelation: "subcontractors";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_orders: {
        Row: {
          id: string;
          customer_id: string;
          requested_by: string;
          status: "requested" | "approved" | "rejected" | "cancelled";
          memo: string | null;
          reject_reason: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          work_order_id: string | null;
          sales_order_id: string | null;
          shipping_status: "pending" | "shipped" | "delivered";
          shipped_at: string | null;
          delivered_at: string | null;
          doc_no: number;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          requested_by: string;
          status?: "requested" | "approved" | "rejected" | "cancelled";
          memo?: string | null;
          reject_reason?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          work_order_id?: string | null;
          sales_order_id?: string | null;
          shipping_status?: "pending" | "shipped" | "delivered";
          shipped_at?: string | null;
          delivered_at?: string | null;
          doc_no?: number;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          requested_by?: string;
          status?: "requested" | "approved" | "rejected" | "cancelled";
          memo?: string | null;
          reject_reason?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          work_order_id?: string | null;
          sales_order_id?: string | null;
          shipping_status?: "pending" | "shipped" | "delivered";
          shipped_at?: string | null;
          delivered_at?: string | null;
          doc_no?: number;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_orders_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_orders_work_order_id_fkey";
            columns: ["work_order_id"];
            isOneToOne: false;
            referencedRelation: "work_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_orders_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_order_items: {
        Row: {
          id: string;
          customer_order_id: string;
          product_id: string;
          quantity: number;
          unit_price: number;
          work_order_id: string | null;
          sales_order_id: string | null;
        };
        Insert: {
          id?: string;
          customer_order_id: string;
          product_id: string;
          quantity: number;
          unit_price?: number;
          work_order_id?: string | null;
          sales_order_id?: string | null;
        };
        Update: {
          id?: string;
          customer_order_id?: string;
          product_id?: string;
          quantity?: number;
          unit_price?: number;
          work_order_id?: string | null;
          sales_order_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_order_items_customer_order_id_fkey";
            columns: ["customer_order_id"];
            isOneToOne: false;
            referencedRelation: "customer_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_order_items_work_order_id_fkey";
            columns: ["work_order_id"];
            isOneToOne: false;
            referencedRelation: "work_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_order_items_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory: {
        Row: {
          id: string;
          product_id: string;
          warehouse_id: string;
          quantity: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          warehouse_id: string;
          quantity?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          warehouse_id?: string;
          quantity?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      locations: {
        Row: {
          id: string;
          warehouse_id: string;
          rack: string;
          tier: number;
          position: number;
          code: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          warehouse_id: string;
          rack: string;
          tier: number;
          position: number;
          code: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          warehouse_id?: string;
          rack?: string;
          tier?: number;
          position?: number;
          code?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "locations_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_locations: {
        Row: {
          id: string;
          product_id: string;
          location_id: string;
          quantity: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          location_id: string;
          quantity?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          location_id?: string;
          quantity?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_locations_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_locations_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      location_stock_history: {
        Row: {
          id: string;
          location_id: string | null;
          location_code: string;
          product_id: string | null;
          product_sku: string | null;
          product_name: string | null;
          product_spec: string | null;
          previous_quantity: number | null;
          new_quantity: number | null;
          actor: string | null;
          created_at: string;
          reason: "manual" | "in" | "out";
        };
        Insert: {
          id?: string;
          location_id?: string | null;
          location_code: string;
          product_id?: string | null;
          product_sku?: string | null;
          product_name?: string | null;
          product_spec?: string | null;
          previous_quantity?: number | null;
          new_quantity?: number | null;
          actor?: string | null;
          created_at?: string;
          reason?: "manual" | "in" | "out";
        };
        Update: {
          id?: string;
          location_id?: string | null;
          location_code?: string;
          product_id?: string | null;
          product_sku?: string | null;
          product_name?: string | null;
          product_spec?: string | null;
          previous_quantity?: number | null;
          new_quantity?: number | null;
          actor?: string | null;
          created_at?: string;
          reason?: "manual" | "in" | "out";
        };
        Relationships: [
          {
            foreignKeyName: "location_stock_history_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "location_stock_history_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "location_stock_history_actor_fkey";
            columns: ["actor"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      order_item_location_stock: {
        Row: {
          id: string;
          order_type: "sale" | "purchase" | "production";
          order_id: string;
          product_id: string;
          location_id: string;
          quantity_delta: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_type: "sale" | "purchase" | "production";
          order_id: string;
          product_id: string;
          location_id: string;
          quantity_delta: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_type?: "sale" | "purchase" | "production";
          order_id?: string;
          product_id?: string;
          location_id?: string;
          quantity_delta?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_item_location_stock_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_item_location_stock_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_transactions: {
        Row: {
          id: string;
          product_id: string;
          warehouse_id: string;
          type: "in" | "out" | "adjustment";
          quantity: number;
          reference: string | null;
          note: string | null;
          created_by: string | null;
          sales_order_id: string | null;
          purchase_order_id: string | null;
          created_at: string;
          transaction_date: string;
          counted_absolute_quantity: number | null;
        };
        Insert: {
          id?: string;
          product_id: string;
          warehouse_id: string;
          type: "in" | "out" | "adjustment";
          quantity: number;
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          created_at?: string;
          transaction_date?: string;
          counted_absolute_quantity?: number | null;
        };
        Update: {
          id?: string;
          product_id?: string;
          warehouse_id?: string;
          type?: "in" | "out" | "adjustment";
          quantity?: number;
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          created_at?: string;
          transaction_date?: string;
          counted_absolute_quantity?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      future_order_checks: {
        Row: {
          id: string;
          tenant_id: string;
          order_kind: "sale" | "purchase";
          order_id: string;
          checked_by: string | null;
          checked_at: string;
          is_demo: boolean;
          previous_date: string | null;
          actual_date: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          order_kind: "sale" | "purchase";
          order_id: string;
          checked_by?: string | null;
          checked_at?: string;
          is_demo?: boolean;
          previous_date?: string | null;
          actual_date?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          order_kind?: "sale" | "purchase";
          order_id?: string;
          checked_by?: string | null;
          checked_at?: string;
          is_demo?: boolean;
        };
        Relationships: [];
      };
      data_check_runs: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          run_at: string;
          trigger_kind: "auto" | "manual" | "fix";
          run_by: string | null;
          duration_ms: number;
          check_count: number;
          problem_count: number;
          info_count: number;
          summary: Json;
          details: Json;
          note: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          run_at?: string;
          trigger_kind: "auto" | "manual" | "fix";
          run_by?: string | null;
          duration_ms?: number;
          check_count?: number;
          problem_count?: number;
          info_count?: number;
          summary?: Json;
          details?: Json;
          note?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          run_at?: string;
          trigger_kind?: "auto" | "manual" | "fix";
          run_by?: string | null;
          duration_ms?: number;
          check_count?: number;
          problem_count?: number;
          info_count?: number;
          summary?: Json;
          details?: Json;
          note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "data_check_runs_run_by_fkey";
            columns: ["run_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_loans: {
        Row: {
          id: string;
          tenant_id: string;
          customer_id: string;
          warehouse_id: string;
          loan_date: string;
          due_date: string | null;
          status: "open" | "returned" | "cancelled";
          memo: string | null;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
          closed_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          customer_id: string;
          warehouse_id: string;
          loan_date?: string;
          due_date?: string | null;
          status?: "open" | "returned" | "cancelled";
          memo?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
          closed_at?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          customer_id?: string;
          warehouse_id?: string;
          loan_date?: string;
          due_date?: string | null;
          status?: "open" | "returned" | "cancelled";
          memo?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
          closed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_loans_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_loans_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_loan_items: {
        Row: {
          id: string;
          tenant_id: string;
          loan_id: string;
          product_id: string;
          quantity: number;
          returned_quantity: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          loan_id: string;
          product_id: string;
          quantity: number;
          returned_quantity?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          loan_id?: string;
          product_id?: string;
          quantity?: number;
          returned_quantity?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_loan_items_loan_id_fkey";
            columns: ["loan_id"];
            isOneToOne: false;
            referencedRelation: "stock_loans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_loan_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_transfers: {
        Row: {
          id: string;
          tenant_id: string;
          from_warehouse_id: string;
          to_warehouse_id: string;
          transfer_date: string;
          memo: string | null;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          from_warehouse_id: string;
          to_warehouse_id: string;
          transfer_date?: string;
          memo?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          from_warehouse_id?: string;
          to_warehouse_id?: string;
          transfer_date?: string;
          memo?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_transfers_from_warehouse_id_fkey";
            columns: ["from_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_transfers_to_warehouse_id_fkey";
            columns: ["to_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_transfers_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_timeline_events: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          created_at: string;
          policy: string;
          product_id: string | null;
          warehouse_id: string | null;
          transaction_id: string | null;
          reference: string | null;
          transaction_date: string | null;
          min_quantity: number;
          min_date: string;
          override_id: string | null;
          override_reason: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          created_at?: string;
          policy: string;
          product_id?: string | null;
          warehouse_id?: string | null;
          transaction_id?: string | null;
          reference?: string | null;
          transaction_date?: string | null;
          min_quantity: number;
          min_date: string;
          override_id?: string | null;
          override_reason?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          created_at?: string;
          policy?: string;
          product_id?: string | null;
          warehouse_id?: string | null;
          transaction_id?: string | null;
          reference?: string | null;
          transaction_date?: string | null;
          min_quantity?: number;
          min_date?: string;
          override_id?: string | null;
          override_reason?: string | null;
        };
        Relationships: [];
      };
      stock_timeline_overrides: {
        Row: { id: string; tenant_id: string; is_demo: boolean; created_at: string; created_by: string | null; reason: string; expires_at: string };
        Insert: { id?: string; tenant_id?: string; is_demo?: boolean; created_at?: string; created_by?: string | null; reason: string; expires_at: string };
        Update: { id?: string; tenant_id?: string; is_demo?: boolean; created_at?: string; created_by?: string | null; reason?: string; expires_at?: string };
        Relationships: [];
      };
      stock_transfer_items: {
        Row: {
          id: string;
          tenant_id: string;
          stock_transfer_id: string;
          product_id: string;
          quantity: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          stock_transfer_id: string;
          product_id: string;
          quantity: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          stock_transfer_id?: string;
          product_id?: string;
          quantity?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_transfer_items_stock_transfer_id_fkey";
            columns: ["stock_transfer_id"];
            isOneToOne: false;
            referencedRelation: "stock_transfers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_transfer_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      company_profile: {
        Row: {
          id: number;
          name: string;
          business_number: string | null;
          representative_name: string | null;
          address: string | null;
          business_type: string | null;
          business_item: string | null;
          phone: string | null;
          fax_number: string | null;
          manager_name: string | null;
          manager_phone: string | null;
          email: string | null;
          greeting_message: string | null;
          logo_wordmark_url: string | null;
          logo_mark_url: string | null;
          seal_image_url: string | null;
          office_lat: number | null;
          office_lng: number | null;
          office_radius_m: number;
          updated_at: string;
        };
        Insert: {
          id?: number;
          name?: string;
          business_number?: string | null;
          representative_name?: string | null;
          address?: string | null;
          business_type?: string | null;
          business_item?: string | null;
          phone?: string | null;
          fax_number?: string | null;
          manager_name?: string | null;
          manager_phone?: string | null;
          email?: string | null;
          greeting_message?: string | null;
          logo_wordmark_url?: string | null;
          logo_mark_url?: string | null;
          seal_image_url?: string | null;
          office_lat?: number | null;
          office_lng?: number | null;
          office_radius_m?: number;
          updated_at?: string;
        };
        Update: {
          id?: number;
          name?: string;
          business_number?: string | null;
          representative_name?: string | null;
          address?: string | null;
          business_type?: string | null;
          business_item?: string | null;
          phone?: string | null;
          fax_number?: string | null;
          manager_name?: string | null;
          manager_phone?: string | null;
          email?: string | null;
          greeting_message?: string | null;
          logo_wordmark_url?: string | null;
          logo_mark_url?: string | null;
          seal_image_url?: string | null;
          office_lat?: number | null;
          office_lng?: number | null;
          office_radius_m?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      input_formulas: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          entity: string;
          entity_id: string;
          line_key: string;
          field: string;
          formula: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          entity: string;
          entity_id: string;
          line_key: string;
          field: string;
          formula: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          entity?: string;
          entity_id?: string;
          line_key?: string;
          field?: string;
          formula?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          id: string;
          name: string;
          customer_code: string;
          business_number: string | null;
          representative_name: string | null;
          contact_name: string | null;
          email: string | null;
          phone: string | null;
          address: string | null;
          notes: string | null;
          payment_terms: string | null;
          document_type: "출고증" | "명세표";
          delivery_note_variant: "sns_filtech" | "zenith_tech" | "ket_solution" | null;
          sales_export_template: "generic" | "filter_box" | "filter_no_box" | "paper_roll" | "wote_ledger";
          business_type: string | null;
          business_item: string | null;
          created_at: string;
          tenant_id: string;
          is_demo: boolean;
        };
        Insert: {
          id?: string;
          name: string;
          customer_code?: string;
          business_number?: string | null;
          representative_name?: string | null;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          payment_terms?: string | null;
          document_type?: "출고증" | "명세표";
          delivery_note_variant?: "sns_filtech" | "zenith_tech" | "ket_solution" | null;
          sales_export_template?: "generic" | "filter_box" | "filter_no_box" | "paper_roll" | "wote_ledger";
          business_type?: string | null;
          business_item?: string | null;
          created_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Update: {
          id?: string;
          name?: string;
          customer_code?: string;
          business_number?: string | null;
          representative_name?: string | null;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          payment_terms?: string | null;
          document_type?: "출고증" | "명세표";
          delivery_note_variant?: "sns_filtech" | "zenith_tech" | "ket_solution" | null;
          sales_export_template?: "generic" | "filter_box" | "filter_no_box" | "paper_roll" | "wote_ledger";
          business_type?: string | null;
          business_item?: string | null;
          created_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Relationships: [];
      };
      sales_activities: {
        Row: {
          id: string;
          tenant_id: string;
          customer_id: string;
          activity_type: "전화" | "방문" | "이메일" | "기타";
          subject: string;
          content: string | null;
          activity_date: string;
          next_action_date: string | null;
          next_action_memo: string | null;
          next_action_done: boolean;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          customer_id: string;
          activity_type?: "전화" | "방문" | "이메일" | "기타";
          subject: string;
          content?: string | null;
          activity_date?: string;
          next_action_date?: string | null;
          next_action_memo?: string | null;
          next_action_done?: boolean;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          customer_id?: string;
          activity_type?: "전화" | "방문" | "이메일" | "기타";
          subject?: string;
          content?: string | null;
          activity_date?: string;
          next_action_date?: string | null;
          next_action_memo?: string | null;
          next_action_done?: boolean;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sales_activities_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      quotes: {
        Row: {
          id: string;
          tenant_id: string;
          customer_id: string;
          doc_no: number;
          quote_date: string;
          valid_until: string | null;
          status: "draft" | "sent" | "accepted" | "rejected" | "expired";
          memo: string | null;
          converted_sales_order_id: string | null;
          sent_at: string | null;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          customer_id: string;
          doc_no?: number;
          quote_date?: string;
          valid_until?: string | null;
          status?: "draft" | "sent" | "accepted" | "rejected" | "expired";
          memo?: string | null;
          converted_sales_order_id?: string | null;
          sent_at?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          customer_id?: string;
          doc_no?: number;
          quote_date?: string;
          valid_until?: string | null;
          status?: "draft" | "sent" | "accepted" | "rejected" | "expired";
          memo?: string | null;
          converted_sales_order_id?: string | null;
          sent_at?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quotes_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quotes_converted_sales_order_id_fkey";
            columns: ["converted_sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      quote_items: {
        Row: {
          id: string;
          tenant_id: string;
          quote_id: string;
          product_id: string | null;
          custom_name: string | null;
          spec: string | null;
          quantity: number;
          unit_price: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          quote_id: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity: number;
          unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          quote_id?: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity?: number;
          unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quote_items_quote_id_fkey";
            columns: ["quote_id"];
            isOneToOne: false;
            referencedRelation: "quotes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_requests: {
        Row: {
          id: string;
          tenant_id: string;
          supplier_id: string;
          request_date: string;
          memo: string | null;
          status: "draft" | "pending" | "approved" | "rejected";
          approval_document_id: string | null;
          decided_at: string | null;
          decided_by: string | null;
          converted_purchase_order_id: string | null;
          is_demo: boolean;
          requested_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          supplier_id: string;
          request_date?: string;
          memo?: string | null;
          status?: "draft" | "pending" | "approved" | "rejected";
          approval_document_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          converted_purchase_order_id?: string | null;
          is_demo?: boolean;
          requested_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          supplier_id?: string;
          request_date?: string;
          memo?: string | null;
          status?: "draft" | "pending" | "approved" | "rejected";
          approval_document_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          converted_purchase_order_id?: string | null;
          is_demo?: boolean;
          requested_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_requests_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_requests_converted_purchase_order_id_fkey";
            columns: ["converted_purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_request_items: {
        Row: {
          id: string;
          tenant_id: string;
          purchase_request_id: string;
          product_id: string | null;
          custom_name: string | null;
          spec: string | null;
          quantity: number;
          estimated_unit_price: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          purchase_request_id: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity: number;
          estimated_unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          purchase_request_id?: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity?: number;
          estimated_unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_request_items_purchase_request_id_fkey";
            columns: ["purchase_request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_request_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_quote_requests: {
        Row: {
          id: string;
          tenant_id: string;
          request_date: string;
          memo: string | null;
          status: "open" | "closed";
          target_supplier_ids: string[];
          selected_supplier_id: string | null;
          converted_purchase_request_id: string | null;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          request_date?: string;
          memo?: string | null;
          status?: "open" | "closed";
          target_supplier_ids?: string[];
          selected_supplier_id?: string | null;
          converted_purchase_request_id?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          request_date?: string;
          memo?: string | null;
          status?: "open" | "closed";
          target_supplier_ids?: string[];
          selected_supplier_id?: string | null;
          converted_purchase_request_id?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_quote_requests_selected_supplier_id_fkey";
            columns: ["selected_supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_quote_requests_converted_purchase_request_id_fkey";
            columns: ["converted_purchase_request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_quote_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_quote_request_items: {
        Row: {
          id: string;
          tenant_id: string;
          purchase_quote_request_id: string;
          product_id: string | null;
          custom_name: string | null;
          spec: string | null;
          quantity: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          purchase_quote_request_id: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          purchase_quote_request_id?: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_quote_request_items_purchase_quote_request_id_fkey";
            columns: ["purchase_quote_request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_quote_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_quote_request_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_quote_prices: {
        Row: {
          id: string;
          tenant_id: string;
          purchase_quote_request_id: string;
          purchase_quote_request_item_id: string;
          supplier_id: string;
          unit_price: number;
          remark: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          purchase_quote_request_id: string;
          purchase_quote_request_item_id: string;
          supplier_id: string;
          unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          purchase_quote_request_id?: string;
          purchase_quote_request_item_id?: string;
          supplier_id?: string;
          unit_price?: number;
          remark?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_quote_prices_purchase_quote_request_id_fkey";
            columns: ["purchase_quote_request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_quote_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_quote_prices_purchase_quote_request_item_id_fkey";
            columns: ["purchase_quote_request_item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_quote_request_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_quote_prices_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_payments: {
        Row: {
          id: string;
          customer_id: string;
          paid_at: string;
          amount: number;
          method: string | null;
          memo: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          paid_at: string;
          amount: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          paid_at?: string;
          amount?: number;
          method?: string | null;
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_payments_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_product_prices: {
        Row: {
          id: string;
          customer_id: string;
          product_id: string;
          unit_price: number;
          notes: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          product_id: string;
          unit_price?: number;
          notes?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          product_id?: string;
          unit_price?: number;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_product_prices_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_product_prices_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      price_change_schedules: {
        Row: {
          id: string;
          customer_id: string;
          product_id: string;
          new_unit_price: number;
          effective_date: string;
          applied_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          product_id: string;
          new_unit_price: number;
          effective_date: string;
          applied_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          product_id?: string;
          new_unit_price?: number;
          effective_date?: string;
          applied_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_change_schedules_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_change_schedules_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_change_schedules_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_product_prices: {
        Row: {
          id: string;
          supplier_id: string;
          product_id: string;
          unit_cost: number;
          notes: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          supplier_id: string;
          product_id: string;
          unit_cost?: number;
          notes?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          supplier_id?: string;
          product_id?: string;
          unit_cost?: number;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_product_prices_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_product_prices_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_price_change_schedules: {
        Row: {
          id: string;
          supplier_id: string;
          product_id: string;
          new_unit_cost: number;
          effective_date: string;
          applied_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          supplier_id: string;
          product_id: string;
          new_unit_cost: number;
          effective_date: string;
          applied_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          supplier_id?: string;
          product_id?: string;
          new_unit_cost?: number;
          effective_date?: string;
          applied_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_price_change_schedules_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_price_change_schedules_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_price_change_schedules_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sales_orders: {
        Row: {
          id: string;
          customer_id: string;
          warehouse_id: string;
          order_date: string;
          memo: string | null;
          payment_method: string | null;
          delivery_method: string | null;
          created_by: string | null;
          created_at: string;
          direct_group_id: string | null;
          doc_no: number;
          is_return: boolean;
          return_reason: string | null;
          is_carryover: boolean;
          invoice_status: string;
          invoice_number: string | null;
          invoice_issued_at: string | null;
          invoice_provider: string;
          tax_type: "과세" | "면세" | "영세";
          evidence_type: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | "샘플증정" | null;
          statement_issued_at: string | null;
          tenant_id: string;
          is_sample: boolean;
        };
        Insert: {
          id?: string;
          customer_id: string;
          warehouse_id: string;
          order_date?: string;
          memo?: string | null;
          payment_method?: string | null;
          delivery_method?: string | null;
          created_by?: string | null;
          created_at?: string;
          direct_group_id?: string | null;
          doc_no?: number;
          is_return?: boolean;
          return_reason?: string | null;
          is_carryover?: boolean;
          invoice_status?: string;
          invoice_number?: string | null;
          invoice_issued_at?: string | null;
          invoice_provider?: string;
          tax_type?: "과세" | "면세" | "영세";
          evidence_type?: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | "샘플증정" | null;
          statement_issued_at?: string | null;
          tenant_id?: string;
          is_sample?: boolean;
        };
        Update: {
          id?: string;
          customer_id?: string;
          warehouse_id?: string;
          order_date?: string;
          memo?: string | null;
          payment_method?: string | null;
          delivery_method?: string | null;
          created_by?: string | null;
          created_at?: string;
          direct_group_id?: string | null;
          doc_no?: number;
          is_return?: boolean;
          return_reason?: string | null;
          is_carryover?: boolean;
          invoice_status?: string;
          invoice_number?: string | null;
          invoice_issued_at?: string | null;
          invoice_provider?: string;
          tax_type?: "과세" | "면세" | "영세";
          evidence_type?: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | "샘플증정" | null;
          statement_issued_at?: string | null;
          tenant_id?: string;
          is_sample?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "sales_orders_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_orders_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      item_kinds: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      sales_order_items: {
        Row: {
          id: string;
          sales_order_id: string;
          product_id: string | null;
          custom_name: string | null;
          spec: string | null;
          quantity: number;
          unit_price: number;
          unit_cost: number;
          remark: string | null;
          lot_number: string | null;
          source_purchase_item_id: string | null;
          created_at: string;
          line_no: number | null;
          item_kind_id: string | null;
          custom_cost: number | null;
        };
        Insert: {
          id?: string;
          sales_order_id: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity: number;
          unit_price?: number;
          unit_cost?: number;
          remark?: string | null;
          lot_number?: string | null;
          source_purchase_item_id?: string | null;
          created_at?: string;
          line_no?: number | null;
          item_kind_id?: string | null;
          custom_cost?: number | null;
        };
        Update: {
          id?: string;
          sales_order_id?: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity?: number;
          unit_price?: number;
          unit_cost?: number;
          remark?: string | null;
          lot_number?: string | null;
          source_purchase_item_id?: string | null;
          created_at?: string;
          line_no?: number | null;
          item_kind_id?: string | null;
          custom_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "sales_order_items_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_order_items_item_kind_id_fkey";
            columns: ["item_kind_id"];
            isOneToOne: false;
            referencedRelation: "item_kinds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      tax_invoices: {
        Row: {
          id: string;
          tenant_id: string;
          sales_order_id: string;
          customer_id: string;
          invoice_type: "general" | "zero_rate" | "consignment" | "consignment_zero_rate";
          issue_date: string;
          supply_amount: number;
          tax_amount: number;
          total_amount: number;
          cash_amount: number;
          check_amount: number;
          note_amount: number;
          credit_amount: number;
          claim_type: "claim" | "receipt";
          remark: string | null;
          consignee_name: string | null;
          consignee_business_number: string | null;
          consignee_representative_name: string | null;
          original_invoice_id: string | null;
          modification_reason:
            | "error_correction"
            | "duplicate_issued"
            | "supply_amount_change"
            | "contract_cancelled"
            | "goods_returned"
            | "export_lc_after"
            | null;
          hometax_uploaded_at: string | null;
          created_by: string | null;
          created_at: string;
          is_demo: boolean;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          sales_order_id: string;
          customer_id: string;
          invoice_type?: "general" | "zero_rate" | "consignment" | "consignment_zero_rate";
          issue_date: string;
          supply_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          cash_amount?: number;
          check_amount?: number;
          note_amount?: number;
          credit_amount?: number;
          claim_type?: "claim" | "receipt";
          remark?: string | null;
          consignee_name?: string | null;
          consignee_business_number?: string | null;
          consignee_representative_name?: string | null;
          original_invoice_id?: string | null;
          modification_reason?:
            | "error_correction"
            | "duplicate_issued"
            | "supply_amount_change"
            | "contract_cancelled"
            | "goods_returned"
            | "export_lc_after"
            | null;
          hometax_uploaded_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          sales_order_id?: string;
          customer_id?: string;
          invoice_type?: "general" | "zero_rate" | "consignment" | "consignment_zero_rate";
          issue_date?: string;
          supply_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          cash_amount?: number;
          check_amount?: number;
          note_amount?: number;
          credit_amount?: number;
          claim_type?: "claim" | "receipt";
          remark?: string | null;
          consignee_name?: string | null;
          consignee_business_number?: string | null;
          consignee_representative_name?: string | null;
          original_invoice_id?: string | null;
          modification_reason?:
            | "error_correction"
            | "duplicate_issued"
            | "supply_amount_change"
            | "contract_cancelled"
            | "goods_returned"
            | "export_lc_after"
            | null;
          hometax_uploaded_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tax_invoices_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tax_invoices_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tax_invoices_original_invoice_id_fkey";
            columns: ["original_invoice_id"];
            isOneToOne: false;
            referencedRelation: "tax_invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      tax_invoice_items: {
        Row: {
          id: string;
          tenant_id: string;
          tax_invoice_id: string;
          line_date: string | null;
          item_name: string;
          spec: string | null;
          quantity: number | null;
          unit_price: number | null;
          supply_amount: number;
          tax_amount: number;
          remark: string | null;
          sort_order: number;
          is_demo: boolean;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          tax_invoice_id: string;
          line_date?: string | null;
          item_name: string;
          spec?: string | null;
          quantity?: number | null;
          unit_price?: number | null;
          supply_amount?: number;
          tax_amount?: number;
          remark?: string | null;
          sort_order?: number;
          is_demo?: boolean;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          tax_invoice_id?: string;
          line_date?: string | null;
          item_name?: string;
          spec?: string | null;
          quantity?: number | null;
          unit_price?: number | null;
          supply_amount?: number;
          tax_amount?: number;
          remark?: string | null;
          sort_order?: number;
          is_demo?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "tax_invoice_items_tax_invoice_id_fkey";
            columns: ["tax_invoice_id"];
            isOneToOne: false;
            referencedRelation: "tax_invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_orders: {
        Row: {
          id: string;
          supplier_id: string;
          warehouse_id: string;
          purchase_date: string;
          memo: string | null;
          payment_method: string | null;
          delivery_method: string | null;
          created_by: string | null;
          created_at: string;
          direct_group_id: string | null;
          doc_no: number;
          is_carryover: boolean;
          tax_type: "과세" | "면세" | "영세";
          evidence_type: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | null;
          statement_issued_at: string | null;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          supplier_id: string;
          warehouse_id: string;
          purchase_date?: string;
          memo?: string | null;
          payment_method?: string | null;
          delivery_method?: string | null;
          created_by?: string | null;
          created_at?: string;
          direct_group_id?: string | null;
          doc_no?: number;
          is_carryover?: boolean;
          tax_type?: "과세" | "면세" | "영세";
          evidence_type?: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | null;
          statement_issued_at?: string | null;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          supplier_id?: string;
          warehouse_id?: string;
          purchase_date?: string;
          memo?: string | null;
          payment_method?: string | null;
          delivery_method?: string | null;
          created_by?: string | null;
          created_at?: string;
          direct_group_id?: string | null;
          doc_no?: number;
          is_carryover?: boolean;
          tax_type?: "과세" | "면세" | "영세";
          evidence_type?: "세금계산서" | "계산서" | "현금영수증" | "카드매출전표" | null;
          statement_issued_at?: string | null;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_order_items: {
        Row: {
          id: string;
          purchase_order_id: string;
          product_id: string | null;
          custom_name: string | null;
          spec: string | null;
          quantity: number;
          unit_cost: number;
          remark: string | null;
          lot_number: string | null;
          created_at: string;
          line_no: number | null;
          item_kind_id: string | null;
          remaining_quantity: number;
        };
        Insert: {
          id?: string;
          purchase_order_id: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity: number;
          unit_cost?: number;
          remark?: string | null;
          lot_number?: string | null;
          created_at?: string;
          line_no?: number | null;
          item_kind_id?: string | null;
          remaining_quantity?: number;
        };
        Update: {
          id?: string;
          purchase_order_id?: string;
          product_id?: string | null;
          custom_name?: string | null;
          spec?: string | null;
          quantity?: number;
          unit_cost?: number;
          remark?: string | null;
          lot_number?: string | null;
          created_at?: string;
          line_no?: number | null;
          item_kind_id?: string | null;
          remaining_quantity?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_item_kind_id_fkey";
            columns: ["item_kind_id"];
            isOneToOne: false;
            referencedRelation: "item_kinds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_settlements: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          cutoff_date: string;
          prev_settled_until: string | null;
          product_count: number;
          reduced_quantity: number;
          shortfall_lines: number;
          ack_rows: number;
          ack_reason: string;
          status: string;
          created_at: string;
          created_by: string | null;
          undone_at: string | null;
          undone_by: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          cutoff_date: string;
          prev_settled_until?: string | null;
          product_count?: number;
          reduced_quantity?: number;
          shortfall_lines?: number;
          ack_rows?: number;
          ack_reason: string;
          status?: string;
          created_at?: string;
          created_by?: string | null;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          cutoff_date?: string;
          prev_settled_until?: string | null;
          product_count?: number;
          reduced_quantity?: number;
          shortfall_lines?: number;
          ack_rows?: number;
          ack_reason?: string;
          status?: string;
          created_at?: string;
          created_by?: string | null;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Relationships: [];
      };
      fifo_reconcile_batches: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          product_id: string;
          reduced_quantity: number;
          lot_count: number;
          created_at: string;
          created_by: string | null;
          undone_at: string | null;
          undone_by: string | null;
          settlement_id: string | null;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          product_id: string;
          reduced_quantity: number;
          lot_count: number;
          created_at?: string;
          created_by?: string | null;
          undone_at?: string | null;
          undone_by?: string | null;
          settlement_id?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          product_id?: string;
          reduced_quantity?: number;
          lot_count?: number;
          created_at?: string;
          created_by?: string | null;
          undone_at?: string | null;
          undone_by?: string | null;
          settlement_id?: string | null;
        };
        Relationships: [];
      };
      fifo_consumptions: {
        Row: {
          id: string;
          purchase_order_item_id: string;
          consumed_quantity: number;
          consumed_unit_cost: number;
          consumed_by_type: string;
          sales_order_item_id: string | null;
          loss_product_id: string | null;
          loss_warehouse_id: string | null;
          reconcile_batch_id: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          purchase_order_item_id: string;
          consumed_quantity: number;
          consumed_unit_cost: number;
          consumed_by_type: string;
          sales_order_item_id?: string | null;
          loss_product_id?: string | null;
          loss_warehouse_id?: string | null;
          reconcile_batch_id?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          purchase_order_item_id?: string;
          consumed_quantity?: number;
          consumed_unit_cost?: number;
          consumed_by_type?: string;
          sales_order_item_id?: string | null;
          loss_product_id?: string | null;
          loss_warehouse_id?: string | null;
          reconcile_batch_id?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fifo_consumptions_purchase_order_item_id_fkey";
            columns: ["purchase_order_item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fifo_consumptions_sales_order_item_id_fkey";
            columns: ["sales_order_item_id"];
            isOneToOne: false;
            referencedRelation: "sales_order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fifo_consumptions_loss_product_id_fkey";
            columns: ["loss_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fifo_consumptions_loss_warehouse_id_fkey";
            columns: ["loss_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      server_error_logs: {
        Row: {
          id: string;
          created_at: string;
          digest: string | null;
          path: string | null;
          route_path: string | null;
          route_type: string | null;
          error_name: string | null;
          message: string | null;
          stack: string | null;
          kind: string;
          duration_ms: number | null;
          db_calls: number | null;
          db_ms: number | null;
        };
        Insert: {
          id?: string;
          created_at?: string;
          digest?: string | null;
          path?: string | null;
          route_path?: string | null;
          route_type?: string | null;
          error_name?: string | null;
          message?: string | null;
          stack?: string | null;
          kind?: string;
          duration_ms?: number | null;
          db_calls?: number | null;
          db_ms?: number | null;
        };
        Update: {
          id?: string;
          created_at?: string;
          digest?: string | null;
          path?: string | null;
          route_path?: string | null;
          route_type?: string | null;
          error_name?: string | null;
          message?: string | null;
          stack?: string | null;
          kind?: string;
          duration_ms?: number | null;
          db_calls?: number | null;
          db_ms?: number | null;
        };
        Relationships: [];
      };
      failure_logs: {
        Row: {
          id: string;
          code: string;
          message_ko: string;
          action: string;
          entity_type: string | null;
          entity_id: string | null;
          detail: string | null;
          context: Json | null;
          actor: string | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          code: string;
          message_ko: string;
          action: string;
          entity_type?: string | null;
          entity_id?: string | null;
          detail?: string | null;
          context?: Json | null;
          actor?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          code?: string;
          message_ko?: string;
          action?: string;
          entity_type?: string | null;
          entity_id?: string | null;
          detail?: string | null;
          context?: Json | null;
          actor?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "failure_logs_actor_fkey";
            columns: ["actor"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "failure_logs_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_received_invoices: {
        Row: {
          id: string;
          hometax_approval_number: string;
          issue_date: string;
          supplier_business_number: string | null;
          supplier_name: string;
          supply_amount: number;
          tax_amount: number;
          total_amount: number;
          item_summary: string | null;
          purchase_order_id: string | null;
          matched_at: string | null;
          imported_by: string | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
        };
        Insert: {
          id?: string;
          hometax_approval_number: string;
          issue_date: string;
          supplier_business_number?: string | null;
          supplier_name: string;
          supply_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          item_summary?: string | null;
          purchase_order_id?: string | null;
          matched_at?: string | null;
          imported_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Update: {
          id?: string;
          hometax_approval_number?: string;
          issue_date?: string;
          supplier_business_number?: string | null;
          supplier_name?: string;
          supply_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          item_summary?: string | null;
          purchase_order_id?: string | null;
          matched_at?: string | null;
          imported_by?: string | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_received_invoices_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_notes: {
        Row: {
          id: string;
          note_date: string;
          content: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          note_date: string;
          content?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          note_date?: string;
          content?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      paper_calculations: {
        Row: {
          id: string;
          sales_order_id: string | null;
          purchase_order_id: string | null;
          todo_id: string | null;
          paper_w: number;
          paper_h: number;
          input_items: Json;
          layouts: Json;
          total_paper: number;
          total_sheet: number;
          total_prod: number;
          over_prod: number;
          fulfilled: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          todo_id?: string | null;
          paper_w: number;
          paper_h: number;
          input_items: Json;
          layouts?: Json;
          total_paper: number;
          total_sheet: number;
          total_prod: number;
          over_prod: number;
          fulfilled?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          todo_id?: string | null;
          paper_w?: number;
          paper_h?: number;
          input_items?: Json;
          layouts?: Json;
          total_paper?: number;
          total_sheet?: number;
          total_prod?: number;
          over_prod?: number;
          fulfilled?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "paper_calculations_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "paper_calculations_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "paper_calculations_todo_id_fkey";
            columns: ["todo_id"];
            isOneToOne: false;
            referencedRelation: "todos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "paper_calculations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      paper_stock_overrides: {
        Row: {
          id: string;
          sales_order_id: string | null;
          purchase_order_id: string | null;
          auto_quantity: number;
          override_quantity: number;
          note: string | null;
          reverted_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          auto_quantity: number;
          override_quantity: number;
          note?: string | null;
          reverted_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          sales_order_id?: string | null;
          purchase_order_id?: string | null;
          auto_quantity?: number;
          override_quantity?: number;
          note?: string | null;
          reverted_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "paper_stock_overrides_sales_order_id_fkey";
            columns: ["sales_order_id"];
            isOneToOne: false;
            referencedRelation: "sales_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "paper_stock_overrides_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "paper_stock_overrides_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_events: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          title: string;
          description: string;
          location: string;
          start_at: string;
          end_at: string;
          all_day: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          title: string;
          description?: string;
          location?: string;
          start_at: string;
          end_at: string;
          all_day?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          title?: string;
          description?: string;
          location?: string;
          start_at?: string;
          end_at?: string;
          all_day?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_events_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_feed_tokens: {
        Row: {
          user_id: string;
          tenant_id: string;
          is_demo: boolean;
          token: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          tenant_id?: string;
          is_demo?: boolean;
          token?: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          token?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_feed_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      notification_events: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          user_id: string;
          type: string;
          title: string;
          body: string | null;
          url: string | null;
          source_id: string | null;
          is_read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id: string;
          type: string;
          title: string;
          body?: string | null;
          url?: string | null;
          source_id?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          user_id?: string;
          type?: string;
          title?: string;
          body?: string | null;
          url?: string | null;
          source_id?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      support_tickets: {
        Row: {
          id: string;
          tenant_id: string;
          doc_no: number;
          subject: string;
          message: string;
          status: string;
          reply: string | null;
          replied_at: string | null;
          replied_by: string | null;
          is_demo: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          doc_no?: number;
          subject: string;
          message: string;
          status?: string;
          reply?: string | null;
          replied_at?: string | null;
          replied_by?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          doc_no?: number;
          subject?: string;
          message?: string;
          status?: string;
          reply?: string | null;
          replied_at?: string | null;
          replied_by?: string | null;
          is_demo?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "support_tickets_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "support_tickets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_requests: {
        Row: {
          id: string;
          title: string | null;
          content: string;
          amount: number | null;
          department: string | null;
          period_from: string | null;
          period_to: string | null;
          card_type: "개인카드" | "하나법인카드" | "신한법인카드";
          requested_by: string | null;
          created_at: string;
          month_key: string | null;
          status: string;
          approval_document_id: string | null;
          decided_at: string | null;
          decided_by: string | null;
        };
        Insert: {
          id?: string;
          title?: string | null;
          content?: string;
          amount?: number | null;
          department?: string | null;
          period_from?: string | null;
          period_to?: string | null;
          card_type?: "개인카드" | "하나법인카드" | "신한법인카드";
          requested_by?: string | null;
          created_at?: string;
          month_key?: string | null;
          status?: string;
          approval_document_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Update: {
          id?: string;
          title?: string | null;
          content?: string;
          amount?: number | null;
          department?: string | null;
          period_from?: string | null;
          period_to?: string | null;
          card_type?: "개인카드" | "하나법인카드" | "신한법인카드";
          requested_by?: string | null;
          created_at?: string;
          month_key?: string | null;
          status?: string;
          approval_document_id?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_requests_approval_document_id_fkey";
            columns: ["approval_document_id"];
            isOneToOne: false;
            referencedRelation: "approval_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_request_line_items: {
        Row: {
          id: string;
          payment_request_id: string;
          used_at: string;
          vendor: string;
          purpose: string | null;
          amount: number;
          remark: string | null;
          sort_order: number;
          is_highlighted: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          payment_request_id: string;
          used_at: string;
          vendor: string;
          purpose?: string | null;
          amount?: number;
          remark?: string | null;
          sort_order?: number;
          is_highlighted?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          payment_request_id?: string;
          used_at?: string;
          vendor?: string;
          purpose?: string | null;
          amount?: number;
          remark?: string | null;
          sort_order?: number;
          is_highlighted?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_request_line_items_payment_request_id_fkey";
            columns: ["payment_request_id"];
            isOneToOne: false;
            referencedRelation: "payment_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_request_receipts: {
        Row: {
          id: string;
          payment_request_id: string;
          file_path: string;
          file_url: string | null;
          sort_order: number;
          created_by: string | null;
          created_at: string;
          size_bytes: number | null;
        };
        Insert: {
          id?: string;
          payment_request_id: string;
          file_path: string;
          file_url?: string | null;
          sort_order?: number;
          created_by?: string | null;
          created_at?: string;
          size_bytes?: number | null;
        };
        Update: {
          id?: string;
          payment_request_id?: string;
          file_path?: string;
          file_url?: string | null;
          sort_order?: number;
          created_by?: string | null;
          created_at?: string;
          size_bytes?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_request_receipts_payment_request_id_fkey";
            columns: ["payment_request_id"];
            isOneToOne: false;
            referencedRelation: "payment_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_request_receipts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      todos: {
        Row: {
          id: string;
          title: string;
          memo: string;
          items: Json;
          todo_type: "purchase" | "sale" | "both";
          ship_date: string | null;
          supplier_id: string | null;
          customer_id: string | null;
          purchase_done_at: string | null;
          sale_done_at: string | null;
          due_date: string | null;
          done: boolean;
          done_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          tenant_id: string;
          is_demo: boolean;
        };
        Insert: {
          id?: string;
          title: string;
          memo?: string;
          items?: Json;
          todo_type?: "purchase" | "sale" | "both";
          ship_date?: string | null;
          supplier_id?: string | null;
          customer_id?: string | null;
          purchase_done_at?: string | null;
          sale_done_at?: string | null;
          due_date?: string | null;
          done?: boolean;
          done_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Update: {
          id?: string;
          title?: string;
          memo?: string;
          items?: Json;
          todo_type?: "purchase" | "sale" | "both";
          ship_date?: string | null;
          supplier_id?: string | null;
          customer_id?: string | null;
          purchase_done_at?: string | null;
          sale_done_at?: string | null;
          due_date?: string | null;
          done?: boolean;
          done_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          tenant_id?: string;
          is_demo?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "todos_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "todos_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "todos_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      announcements: {
        Row: {
          id: string;
          title: string;
          content: string;
          pinned: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          content?: string;
          pinned?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          content?: string;
          pinned?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "announcements_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      announcement_reads: {
        Row: {
          announcement_id: string;
          user_id: string;
          read_at: string;
        };
        Insert: {
          announcement_id: string;
          user_id: string;
          read_at?: string;
        };
        Update: {
          announcement_id?: string;
          user_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey";
            columns: ["announcement_id"];
            isOneToOne: false;
            referencedRelation: "announcements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "announcement_reads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      messenger_messages: {
        Row: {
          id: string;
          channel_id: string;
          sender_id: string | null;
          content: string;
          file_url: string | null;
          file_path: string | null;
          file_name: string | null;
          file_size: number | null;
          erp_ref: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          channel_id: string;
          sender_id?: string | null;
          content?: string;
          file_url?: string | null;
          file_path?: string | null;
          file_name?: string | null;
          file_size?: number | null;
          erp_ref?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          channel_id?: string;
          sender_id?: string | null;
          content?: string;
          file_url?: string | null;
          file_path?: string | null;
          file_name?: string | null;
          file_size?: number | null;
          erp_ref?: Json | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messenger_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messenger_messages_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "messenger_channels";
            referencedColumns: ["id"];
          },
        ];
      };
      messenger_channels: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          type: string;
          name: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          type: string;
          name?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          type?: string;
          name?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      messenger_channel_members: {
        Row: {
          channel_id: string;
          user_id: string;
          tenant_id: string;
          is_demo: boolean;
          joined_at: string;
        };
        Insert: {
          channel_id: string;
          user_id: string;
          tenant_id?: string;
          is_demo?: boolean;
          joined_at?: string;
        };
        Update: {
          channel_id?: string;
          user_id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messenger_channel_members_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "messenger_channels";
            referencedColumns: ["id"];
          },
        ];
      };
      messenger_system_alert_state: {
        Row: {
          id: string;
          tenant_id: string;
          is_demo: boolean;
          alert_type: "low_stock" | "todo_due" | "receivable_overdue";
          source_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          is_demo: boolean;
          alert_type: "low_stock" | "todo_due" | "receivable_overdue";
          source_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          alert_type?: "low_stock" | "todo_due" | "receivable_overdue";
          source_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      mail_accounts: {
        Row: {
          id: string;
          tenant_id: string;
          user_id: string;
          email_address: string;
          display_name: string | null;
          imap_host: string;
          imap_port: number;
          smtp_host: string;
          smtp_port: number;
          username: string;
          encrypted_app_password: string;
          is_active: boolean;
          last_synced_at: string | null;
          last_sync_error: string | null;
          last_synced_uid: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          user_id: string;
          email_address: string;
          display_name?: string | null;
          imap_host?: string;
          imap_port?: number;
          smtp_host?: string;
          smtp_port?: number;
          username: string;
          encrypted_app_password: string;
          is_active?: boolean;
          last_synced_at?: string | null;
          last_sync_error?: string | null;
          last_synced_uid?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          user_id?: string;
          email_address?: string;
          display_name?: string | null;
          imap_host?: string;
          imap_port?: number;
          smtp_host?: string;
          smtp_port?: number;
          username?: string;
          encrypted_app_password?: string;
          is_active?: boolean;
          last_synced_at?: string | null;
          last_sync_error?: string | null;
          last_synced_uid?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      mail_messages: {
        Row: {
          id: string;
          tenant_id: string;
          mail_account_id: string;
          user_id: string;
          folder: string;
          uid: number;
          message_id: string | null;
          subject: string | null;
          from_address: string | null;
          from_name: string | null;
          to_addresses: Json;
          cc_addresses: Json;
          sent_at: string | null;
          body_text: string | null;
          body_html: string | null;
          snippet: string | null;
          has_attachments: boolean;
          is_read: boolean;
          is_starred: boolean;
          size_bytes: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          mail_account_id: string;
          user_id: string;
          folder: string;
          uid: number;
          message_id?: string | null;
          subject?: string | null;
          from_address?: string | null;
          from_name?: string | null;
          to_addresses?: Json;
          cc_addresses?: Json;
          sent_at?: string | null;
          body_text?: string | null;
          body_html?: string | null;
          snippet?: string | null;
          has_attachments?: boolean;
          is_read?: boolean;
          is_starred?: boolean;
          size_bytes?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          mail_account_id?: string;
          user_id?: string;
          folder?: string;
          uid?: number;
          message_id?: string | null;
          subject?: string | null;
          from_address?: string | null;
          from_name?: string | null;
          to_addresses?: Json;
          cc_addresses?: Json;
          sent_at?: string | null;
          body_text?: string | null;
          body_html?: string | null;
          snippet?: string | null;
          has_attachments?: boolean;
          is_read?: boolean;
          is_starred?: boolean;
          size_bytes?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mail_messages_mail_account_id_fkey";
            columns: ["mail_account_id"];
            isOneToOne: false;
            referencedRelation: "mail_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      mail_attachments: {
        Row: {
          id: string;
          tenant_id: string;
          mail_message_id: string;
          user_id: string;
          filename: string;
          content_type: string | null;
          size_bytes: number | null;
          storage_path: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string;
          mail_message_id: string;
          user_id: string;
          filename: string;
          content_type?: string | null;
          size_bytes?: number | null;
          storage_path: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          mail_message_id?: string;
          user_id?: string;
          filename?: string;
          content_type?: string | null;
          size_bytes?: number | null;
          storage_path?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mail_attachments_mail_message_id_fkey";
            columns: ["mail_message_id"];
            isOneToOne: false;
            referencedRelation: "mail_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          table_name: string;
          record_id: string;
          action: string;
          actor: string | null;
          old_data: Json | null;
          new_data: Json | null;
          created_at: string;
          is_demo: boolean;
          tenant_id: string;
          tx_id: number | null;
        };
        Insert: {
          id?: string;
          table_name: string;
          record_id: string;
          action: string;
          actor?: string | null;
          old_data?: Json | null;
          new_data?: Json | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
          tx_id?: number | null;
        };
        Update: {
          id?: string;
          table_name?: string;
          record_id?: string;
          action?: string;
          actor?: string | null;
          old_data?: Json | null;
          new_data?: Json | null;
          created_at?: string;
          is_demo?: boolean;
          tenant_id?: string;
          tx_id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_fkey";
            columns: ["actor"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      ui_grid_column_widths: {
        Row: {
          id: string;
          grid_key: string;
          widths: Json;
          is_demo: boolean;
          updated_at: string;
        };
        Insert: {
          id?: string;
          grid_key: string;
          widths: Json;
          is_demo?: boolean;
          updated_at?: string;
        };
        Update: {
          id?: string;
          grid_key?: string;
          widths?: Json;
          is_demo?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      ui_grid_column_visibility: {
        Row: {
          id: string;
          grid_key: string;
          user_id: string;
          hidden_columns: string[];
          updated_at: string;
        };
        Insert: {
          id?: string;
          grid_key: string;
          user_id: string;
          hidden_columns?: string[];
          updated_at?: string;
        };
        Update: {
          id?: string;
          grid_key?: string;
          user_id?: string;
          hidden_columns?: string[];
          updated_at?: string;
        };
        Relationships: [];
      };
      messenger_channel_reads: {
        Row: {
          channel_id: string;
          user_id: string;
          tenant_id: string;
          is_demo: boolean;
          last_read_at: string;
          muted: boolean;
        };
        Insert: {
          channel_id: string;
          user_id: string;
          tenant_id?: string;
          is_demo?: boolean;
          last_read_at?: string;
          muted?: boolean;
        };
        Update: {
          channel_id?: string;
          user_id?: string;
          tenant_id?: string;
          is_demo?: boolean;
          last_read_at?: string;
          muted?: boolean;
        };
        Relationships: [];
      };
      tenant_dashboard_layout: {
        Row: {
          tenant_id: string;
          layout: Json;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          tenant_id?: string;
          layout: Json;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          tenant_id?: string;
          layout?: Json;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ui_dashboard_layout: {
        Row: {
          user_id: string;
          layout: Json;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          layout: Json;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          layout?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      mark_messenger_channel_read: {
        Args: { p_channel_id: string };
        Returns: undefined;
      };
      set_messenger_channel_muted: {
        Args: { p_channel_id: string; p_muted: boolean };
        Returns: undefined;
      };
      messenger_unmuted_recipients: {
        Args: { p_channel_id: string; p_user_ids: string[] };
        Returns: string[];
      };
      get_messenger_unread: {
        Args: { p_limit?: number };
        Returns: {
          channel_id: string;
          channel_label: string;
          last_sender_name: string | null;
          last_content: string | null;
          last_at: string;
          unread_count: number;
        }[];
      };
      get_or_create_calendar_feed_token: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      regenerate_calendar_feed_token: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      get_or_create_all_channel: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      create_dm_channel: {
        Args: { p_other_user_id: string };
        Returns: string;
      };
      create_group_channel: {
        Args: { p_name: string; p_member_ids: string[] };
        Returns: string;
      };
      leave_messenger_channel: {
        Args: { p_channel_id: string };
        Returns: void;
      };
      is_messenger_channel_member: {
        Args: { p_channel_id: string };
        Returns: boolean;
      };
      get_email_for_username: {
        Args: { p_slug: string; p_username: string };
        Returns: string | null;
      };
      get_portal_email_for_username: {
        Args: { p_username: string };
        Returns: string | null;
      };
      set_tenant_feature_enabled: {
        Args: { p_feature_key: string; p_enabled: boolean };
        Returns: void;
      };
      set_platform_default_feature_enabled: {
        Args: { p_feature_key: string; p_enabled: boolean };
        Returns: void;
      };
      is_approval_step_approver: {
        Args: { p_document_id: string };
        Returns: boolean;
      };
      is_approval_document_owner: {
        Args: { p_document_id: string };
        Returns: boolean;
      };
      is_active_delegate_for: {
        Args: { p_delegator_id: string };
        Returns: boolean;
      };
      submit_approval_document: {
        Args: { p_title: string; p_content: string; p_approver_ids: string[]; p_reference_ids?: string[] };
        Returns: string;
      };
      decide_approval_step: {
        Args: { p_step_id: string; p_decision: string; p_comment?: string | null };
        Returns: void;
      };
      save_approval_draft: {
        Args: {
          p_id: string | null;
          p_title: string;
          p_content: string;
          p_approver_ids?: string[];
          p_reference_ids?: string[];
        };
        Returns: string;
      };
      submit_approval_draft: {
        Args: { p_id: string };
        Returns: void;
      };
      recall_approval_document: {
        Args: { p_id: string };
        Returns: void;
      };
      submit_leave_request: {
        Args: {
          p_start_date: string;
          p_end_date: string;
          p_days: number;
          p_reason: string | null;
          p_approver_ids: string[];
          p_reference_ids?: string[];
          p_leave_unit?: string;
        };
        Returns: string;
      };
      grant_extra_leave: {
        Args: { p_user_id: string; p_year: number; p_days: number; p_reason: string };
        Returns: number;
      };
      submit_payment_request: {
        Args: { p_id: string; p_approver_ids: string[]; p_reference_ids?: string[] };
        Returns: string;
      };
      submit_official_document: {
        Args: { p_official_document_id: string; p_approver_ids: string[]; p_reference_ids?: string[] };
        Returns: string;
      };
      recall_payment_request: {
        Args: { p_id: string };
        Returns: void;
      };
      submit_attendance_correction: {
        Args: {
          p_work_date: string;
          p_requested_clock_in_at: string | null;
          p_requested_clock_out_at: string | null;
          p_reason: string;
          p_approver_ids: string[];
          p_reference_ids?: string[];
        };
        Returns: string;
      };
      update_own_signature: {
        Args: { p_url: string | null };
        Returns: void;
      };
      get_ledger_opening_balance: {
        Args: {
          p_product_id: string;
          p_warehouse_id?: string | null;
          p_before?: string;
        };
        Returns: number;
      };
      backfill_fifo_consumption_for_purchase: {
        Args: { p_purchase_order_item_id: string };
        Returns: void;
      };
      consume_fifo_layers: {
        Args: {
          p_product_id: string;
          p_quantity: number;
          p_consumed_by_type: string;
          p_sales_order_item_id?: string | null;
          p_loss_product_id?: string | null;
          p_loss_warehouse_id?: string | null;
          p_note?: string | null;
          p_created_by?: string | null;
        };
        Returns: number;
      };
      release_fifo_consumption: {
        Args: { p_sales_order_item_id: string };
        Returns: void;
      };
      record_natural_loss: {
        Args: {
          p_product_id: string;
          p_warehouse_id: string;
          p_quantity: number;
          p_note?: string | null;
        };
        Returns: void;
      };
      create_work_order: {
        Args: {
          p_product_id: string;
          p_warehouse_id: string;
          p_quantity: number;
          p_order_date: string;
          p_memo?: string | null;
          p_doc_no?: number | null;
        };
        Returns: string;
      };
      delete_work_order: {
        Args: { p_id: string };
        Returns: void;
      };
      issue_work_order_materials: {
        Args: { p_id: string };
        Returns: void;
      };
      mark_tax_invoices_hometax_uploaded: {
        Args: { p_ids: string[] };
        Returns: number;
      };
      complete_work_order: {
        Args: { p_id: string };
        Returns: void;
      };
      update_work_order_process_step: {
        Args: { p_id: string; p_status: string };
        Returns: void;
      };
      assign_work_order_process_step: {
        Args: { p_id: string; p_subcontractor_id: string | null };
        Returns: void;
      };
      subcontractor_update_step_status: {
        Args: { p_step_id: string; p_status: string };
        Returns: void;
      };
      subcontractor_confirm_receiving: {
        Args: {
          p_step_id: string;
          p_has_defect: boolean;
          p_defect_quantity?: number | null;
          p_note?: string | null;
        };
        Returns: {
          tenant_id: string;
          is_demo: boolean;
          work_order_id: string;
          process_name: string;
          subcontractor_name: string;
        }[];
      };
      subcontractor_report_work_defect: {
        Args: { p_step_id: string; p_quantity: number; p_note?: string | null };
        Returns: void;
      };
      resolve_step_defect_hold: {
        Args: { p_step_id: string };
        Returns: void;
      };
      subcontractor_list_work_orders: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          doc_no: number;
          product_name: string;
          product_spec: string | null;
          quantity: number;
          status: string;
          order_date: string;
          created_at: string;
        }[];
      };
      subcontractor_get_work_order: {
        Args: { p_work_order_id: string };
        Returns: {
          id: string;
          doc_no: number;
          product_name: string;
          product_spec: string | null;
          quantity: number;
          status: string;
          order_date: string;
          memo: string | null;
        }[];
      };
      subcontractor_get_work_order_steps: {
        Args: { p_work_order_id: string };
        Returns: {
          id: string;
          process_name: string;
          sort_order: number;
          status: string;
          assignee_kind: string;
          subcontractor_name: string | null;
          started_at: string | null;
          completed_at: string | null;
          shipped_at: string | null;
          received_at: string | null;
          defect_hold: boolean;
          defect_quantity: number;
          returned_quantity: number;
          is_mine: boolean;
        }[];
      };
      subcontractor_list_all_work_order_steps: {
        Args: Record<PropertyKey, never>;
        Returns: {
          work_order_id: string;
          id: string;
          process_name: string;
          sort_order: number;
          status: string;
          assignee_kind: string;
          subcontractor_name: string | null;
          started_at: string | null;
          completed_at: string | null;
          shipped_at: string | null;
          received_at: string | null;
          defect_hold: boolean;
          defect_quantity: number;
          returned_quantity: number;
          is_mine: boolean;
        }[];
      };
      set_work_order_process_step_unit_cost: {
        Args: { p_id: string; p_unit_cost: number | null };
        Returns: void;
      };
      issue_work_order_materials_to_subcontractor: {
        Args: { p_id: string };
        Returns: void;
      };
      consume_subcontractor_material_for_step: {
        Args: { p_step_id: string };
        Returns: void;
      };
      reject_step_defect_hold: {
        Args: { p_step_id: string };
        Returns: void;
      };
      return_work_order_process_step_quantity: {
        Args: { p_step_id: string; p_quantity: number; p_note?: string | null };
        Returns: void;
      };
      get_subcontractor_balances: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; name: string; total: number; paid: number; balance: number }[];
      };
      subcontractor_whoami: {
        Args: Record<PropertyKey, never>;
        Returns: { subcontractor_id: string; subcontractor_name: string; username: string }[];
      };
      portal_identity: {
        Args: Record<PropertyKey, never>;
        Returns: { kind: string; display_name: string; username: string }[];
      };
      portal_whoami: {
        Args: Record<PropertyKey, never>;
        Returns: { customer_id: string; customer_name: string; username: string }[];
      };
      portal_list_catalog: {
        Args: Record<PropertyKey, never>;
        Returns: {
          product_id: string;
          sku: string;
          name: string;
          spec: string | null;
          unit: string;
          unit_price: number;
        }[];
      };
      portal_create_order: {
        Args: { p_items: Json; p_memo?: string | null };
        Returns: string;
      };
      portal_list_orders: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          doc_no: number;
          status: string;
          memo: string | null;
          created_at: string;
          work_order_status: string | null;
          shipping_status: string;
          item_count: number;
          total_amount: number;
        }[];
      };
      portal_get_order: {
        Args: { p_order_id: string };
        Returns: {
          id: string;
          doc_no: number;
          status: string;
          memo: string | null;
          reject_reason: string | null;
          created_at: string;
          work_order_status: string | null;
          shipping_status: string;
          shipped_at: string | null;
          delivered_at: string | null;
        }[];
      };
      portal_get_order_items: {
        Args: { p_order_id: string };
        Returns: {
          product_id: string;
          name: string;
          spec: string | null;
          unit: string;
          quantity: number;
          unit_price: number;
        }[];
      };
      portal_list_order_items: {
        Args: Record<PropertyKey, never>;
        Returns: {
          order_id: string;
          product_id: string;
          name: string;
          spec: string | null;
          unit: string;
          quantity: number;
          unit_price: number;
        }[];
      };
      portal_get_order_process_steps: {
        Args: { p_order_id: string };
        Returns: {
          item_id: string;
          product_name: string;
          process_name: string;
          sort_order: number;
          status: string;
        }[];
      };
      apply_location_stock_delta: {
        Args: { p_product_id: string; p_location_id: string; p_delta: number };
        Returns: void;
      };
      create_quote_with_items: {
        Args: {
          p_customer_id: string;
          p_quote_date: string;
          p_valid_until: string | null;
          p_memo: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      create_purchase_request_with_items: {
        Args: {
          p_supplier_id: string;
          p_request_date: string;
          p_memo: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      create_purchase_quote_request_with_items: {
        Args: {
          p_supplier_ids: string[];
          p_request_date: string;
          p_memo: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      set_purchase_quote_prices: {
        Args: { p_purchase_quote_request_id: string; p_supplier_id: string; p_items: Json };
        Returns: void;
      };
      convert_purchase_quote_request: {
        Args: { p_id: string; p_supplier_id: string };
        Returns: string;
      };
      submit_purchase_request: {
        Args: { p_id: string; p_approver_ids: string[]; p_reference_ids?: string[] };
        Returns: string;
      };
      recall_purchase_request: {
        Args: { p_id: string };
        Returns: void;
      };
      create_stock_loan: {
        Args: {
          p_customer_id: string;
          p_warehouse_id: string;
          p_loan_date: string;
          p_due_date: string | null;
          p_memo: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      return_stock_loan: {
        Args: { p_loan_id: string; p_items: Json };
        Returns: string;
      };
      cancel_stock_loan: {
        Args: { p_loan_id: string };
        Returns: undefined;
      };
      create_stock_transfer_with_items: {
        Args: {
          p_from_warehouse_id: string;
          p_to_warehouse_id: string;
          p_transfer_date: string;
          p_memo: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      delete_stock_transfer: {
        Args: { p_id: string };
        Returns: void;
      };
      create_sale_with_items: {
        Args: {
          p_customer_id: string;
          p_warehouse_id: string;
          p_order_date: string;
          p_memo: string | null;
          p_created_by: string | null;
          p_items: Json;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_doc_no?: number | null;
          p_is_return?: boolean;
          p_return_reason?: string | null;
          p_is_carryover?: boolean;
          p_tax_type?: string;
          p_evidence_type?: string | null;
          p_is_sample?: boolean;
        };
        Returns: string;
      };
      create_purchase_with_items: {
        Args: {
          p_supplier_id: string;
          p_warehouse_id: string;
          p_purchase_date: string;
          p_memo: string | null;
          p_created_by: string | null;
          p_items: Json;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_doc_no?: number | null;
          p_is_carryover?: boolean;
          p_tax_type?: string;
          p_evidence_type?: string | null;
        };
        Returns: string;
      };
      update_sale_with_items: {
        Args: {
          p_id: string;
          p_customer_id: string;
          p_warehouse_id: string;
          p_order_date: string;
          p_memo: string | null;
          p_updated_by: string | null;
          p_items: Json;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_doc_no?: number | null;
          p_is_return?: boolean | null;
          p_return_reason?: string | null;
          p_is_carryover?: boolean | null;
          p_tax_type?: string | null;
          p_evidence_type?: string | null;
          p_is_sample?: boolean | null;
        };
        Returns: string;
      };
      update_purchase_with_items: {
        Args: {
          p_id: string;
          p_supplier_id: string;
          p_warehouse_id: string;
          p_purchase_date: string;
          p_memo: string | null;
          p_updated_by: string | null;
          p_items: Json;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_doc_no?: number | null;
          p_is_carryover?: boolean | null;
          p_tax_type?: string | null;
          p_evidence_type?: string | null;
        };
        Returns: string;
      };
      create_purchase_and_sale_with_items: {
        Args: {
          p_supplier_id: string;
          p_customer_id: string;
          p_warehouse_id: string;
          p_purchase_date: string;
          p_sale_date: string;
          p_purchase_memo: string | null;
          p_sale_memo: string | null;
          p_created_by: string | null;
          p_purchase_items: Json;
          p_sale_items: Json;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_purchase_doc_no?: number | null;
          p_sale_doc_no?: number | null;
          p_sale_delivery_method?: string | null;
          p_tax_type?: string;
          p_evidence_type?: string | null;
        };
        Returns: { purchase_order_id: string; sale_order_id: string }[];
      };
      delete_direct_group: {
        Args: { p_group_id: string; p_deleted_by: string | null };
        Returns: void;
      };
      unlink_direct_group: {
        Args: { p_group_id: string };
        Returns: void;
      };
      replace_direct_group: {
        Args: {
          p_group_id: string;
          p_supplier_id: string;
          p_customer_id: string;
          p_warehouse_id: string;
          p_purchase_date: string;
          p_sale_date: string;
          p_purchase_memo: string | null;
          p_sale_memo: string | null;
          p_created_by: string | null;
          p_purchase_items: unknown;
          p_sale_items: unknown;
          p_payment_method?: string | null;
          p_delivery_method?: string | null;
          p_purchase_doc_no?: number | null;
          p_sale_doc_no?: number | null;
          p_sale_delivery_method?: string | null;
          p_tax_type?: string;
          p_evidence_type?: string | null;
        };
        Returns: { purchase_order_id: string; sale_order_id: string }[];
      };
      delete_sale_with_items: {
        Args: { p_id: string; p_deleted_by: string | null };
        Returns: void;
      };
      delete_purchase_with_items: {
        Args: { p_id: string; p_deleted_by: string | null };
        Returns: void;
      };
      create_payment_request_with_items: {
        Args: {
          p_department: string | null;
          p_period_from: string | null;
          p_period_to: string | null;
          p_card_type: string;
          p_requested_by: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      update_payment_request_with_items: {
        Args: {
          p_id: string;
          p_department: string | null;
          p_period_from: string | null;
          p_period_to: string | null;
          p_card_type: string;
          p_items: Json;
        };
        Returns: string;
      };
      find_or_create_payment_request_bucket: {
        Args: {
          p_department: string;
          p_card_type: string;
          p_month_key: string;
          p_requested_by: string | null;
        };
        Returns: string;
      };
      get_database_size: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_storage_size: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_sales_order_payment_status: {
        Args: { p_order_ids: string[] };
        Returns: { order_id: string; outstanding: number; status: string }[];
      };
      get_purchase_order_payment_status: {
        Args: { p_order_ids: string[] };
        Returns: { order_id: string; outstanding: number; status: string }[];
      };
      get_customer_last_order_dates: {
        Args: { p_customer_ids: string[] };
        Returns: { customer_id: string; last_order_date: string }[];
      };
      get_supplier_last_order_dates: {
        Args: { p_supplier_ids: string[] };
        Returns: { supplier_id: string; last_order_date: string }[];
      };
      ensure_company_profile: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      get_customer_balances: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          total: number;
          paid: number;
          balance: number;
          oldest_unpaid_date: string | null;
        }[];
      };
      get_supplier_balances: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          total: number;
          paid: number;
          balance: number;
          oldest_unpaid_date: string | null;
        }[];
      };
      get_inventory_cache_mismatches: {
        Args: Record<string, never>;
        Returns: {
          product_id: string;
          warehouse_id: string;
          sku: string;
          name: string;
          spec: string | null;
          cached: number;
          computed: number;
        }[];
      };
      run_data_checks: {
        Args: Record<string, never>;
        Returns: string;
      };
      run_data_checks_for_tenant: {
        Args: { p_tenant: string };
        Returns: string | null;
      };
      direct_group_legacy_candidates: {
        Args: Record<string, never>;
        Returns: {
          c_purchase_id: string;
          c_sale_id: string;
          c_purchase_doc_no: number | null;
          c_sale_doc_no: number | null;
          c_created_at: string;
          c_status: string;
        }[];
      };
      apply_direct_group_legacy: {
        Args: Record<string, never>;
        Returns: number;
      };
      fix_order_date_mismatches: {
        Args: Record<string, never>;
        Returns: number;
      };
      recalculate_inventory_cache: {
        Args: Record<string, never>;
        Returns: {
          product_id: string;
          warehouse_id: string;
          sku: string;
          name: string;
          spec: string | null;
          before_quantity: number;
          after_quantity: number;
        }[];
      };
      get_product_ledger_rows: {
        Args: {
          p_product_id: string;
          p_warehouse_id?: string | null;
          p_from?: string | null;
          p_to?: string | null;
        };
        Returns: {
          id: string;
          warehouse_id: string;
          type: "in" | "out" | "adjustment";
          quantity: number;
          transaction_date: string;
          created_at: string;
          reference: string | null;
          note: string | null;
          sales_order_id: string | null;
          purchase_order_id: string | null;
          created_by: string | null;
          balance_after: number;
        }[];
      };
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_demo_actor: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      current_tenant_id: {
        Args: Record<string, never>;
        Returns: string;
      };
      is_platform_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      delete_tenant_hard: {
        Args: { p_tenant_id: string };
        Returns: void;
      };
      is_sandbox_tenant: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      set_tenant_sandbox: {
        Args: { p_tenant_id: string; p_is_sandbox: boolean };
        Returns: void;
      };
      sandbox_reset: {
        Args: Record<string, never>;
        Returns: void;
      };
      sandbox_seed: {
        Args: Record<string, never>;
        Returns: void;
      };
      sandbox_seed_industry: {
        Args: { p_industry: string };
        Returns: string;
      };
      sandbox_seed_stage: {
        Args: { p_stage: number };
        Returns: undefined;
      };
      sandbox_seed_stage_count: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      reply_support_ticket: {
        Args: { p_id: string; p_reply: string; p_status?: string };
        Returns: undefined;
      };
      get_cross_tenant_activity_log: {
        Args: { p_limit?: number };
        Returns: {
          id: string;
          tenant_name: string | null;
          table_name: string;
          action: string;
          actor_name: string | null;
          created_at: string;
        }[];
      };
      get_cross_tenant_failure_log: {
        Args: { p_limit?: number; p_offset?: number };
        Returns: {
          id: string;
          tenant_name: string | null;
          code: string;
          message_ko: string;
          action: string;
          entity_type: string | null;
          detail: string | null;
          actor_name: string | null;
          created_at: string;
          total_count: number;
        }[];
      };
      get_maintenance_flag: {
        Args: Record<PropertyKey, never>;
        Returns: { maintenance_mode: boolean; maintenance_message: string | null }[];
      };
      purge_old_failure_logs: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      get_platform_stats: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_table_growth_stats: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_dashboard_layout_bootstrap: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_platform_tenant_list: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          slug: string;
          created_at: string;
          disabled_at: string | null;
          plan: string;
          plan_expires_at: string | null;
          theme: string;
          industry: string | null;
          disabled_features: string[];
        }[];
      };
      grant_stock_timeline_override: {
        Args: { p_reason: string; p_minutes?: number };
        Returns: string;
      };
      set_tenant_stock_policy: {
        Args: { p_tenant_id: string; p_policy: string };
        Returns: void;
      };
      set_tenant_allow_negative_stock: {
        Args: { p_tenant_id: string; p_allow: boolean };
        Returns: void;
      };
      set_tenant_theme: {
        Args: { p_tenant_id: string; p_theme: string };
        Returns: void;
      };
      set_tenant_invoice_forms: {
        Args: { p_tenant_id: string; p_forms: string[] | null };
        Returns: void;
      };
      get_platform_tenant_invoice_forms: {
        Args: Record<string, never>;
        Returns: { tenant_id: string; allowed_invoice_forms: string[] | null }[];
      };
      apply_tenant_feature_preset: {
        Args: { p_tenant_id: string; p_industry: string; p_disable: string[]; p_enable: string[] };
        Returns: void;
      };
      start_tenant_impersonation: {
        Args: { p_tenant_id: string };
        Returns: void;
      };
      stop_tenant_impersonation: {
        Args: Record<string, never>;
        Returns: void;
      };
      get_price_change_history: {
        Args: { p_table_name: string; p_record_id: string };
        Returns: {
          id: string;
          action: string;
          old_unit: number | null;
          new_unit: number | null;
          actor_name: string | null;
          created_at: string;
        }[];
      };
      get_login_block_reason: {
        Args: { p_slug: string; p_username: string };
        Returns: string | null;
      };
      adjust_tenant_points: {
        Args: { p_tenant_id: string; p_delta: number; p_action_type: string | null; p_reason: string | null };
        Returns: number;
      };
      toggle_todo_done: {
        Args: { p_id: string };
        Returns: undefined;
      };
      mark_todo_side_done: {
        Args: { p_id: string; p_side: string; p_order_id?: string };
        Returns: undefined;
      };
      apply_due_price_schedules: {
        Args: { p_customer_id: string | null };
        Returns: undefined;
      };
      apply_due_purchase_price_schedules: {
        Args: { p_supplier_id: string | null };
        Returns: undefined;
      };
      insert_payment_request_line_item: {
        Args: {
          p_payment_request_id: string;
          p_used_at: string;
          p_vendor: string;
          p_purpose: string | null;
          p_amount: number;
          p_remark: string | null;
          p_is_highlighted: boolean;
        };
        Returns: string;
      };
      insert_payment_request_receipt: {
        Args: {
          p_payment_request_id: string;
          p_file_path: string;
          p_file_url: string | null;
          p_created_by: string | null;
          p_size_bytes?: number | null;
        };
        Returns: string;
      };
      get_tenant_quota_status: {
        Args: Record<string, never>;
        Returns: {
          tenant_id: string;
          db_bytes_used: number;
          db_quota_bytes: number;
          db_pct: number;
          file_bytes_used: number;
          file_quota_bytes: number;
          file_pct: number;
        }[];
      };
      increment_tenant_file_usage: {
        Args: { p_delta_bytes: number };
        Returns: number;
      };
      increment_tenant_email_usage: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_platform_r2_usage: {
        Args: Record<string, never>;
        Returns: number;
      };
      increment_tenant_invoice_usage: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_platform_monthly_usage_breakdown: {
        Args: Record<string, never>;
        Returns: {
          tenant_id: string;
          tenant_name: string;
          email_sent_count: number;
          fax_sent_count: number;
          invoice_issued_count: number;
          alimtalk_sent_count: number;
        }[];
      };
      increment_platform_r2_class_a_ops: {
        Args: { p_count?: number };
        Returns: number;
      };
      get_platform_r2_ops_usage: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_monthly_quota_status: {
        Args: Record<string, never>;
        Returns: Json;
      };
      my_tenant_block_reason: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      get_deleted_order_info: {
        Args: { p_kind: string; p_ids: string[] };
        Returns: { order_id: string; doc_no: number | null; party_name: string | null; order_date: string | null; deleted_at: string; deleted_by_name: string | null }[];
      };
      get_stock_as_of: {
        Args: { p_date: string };
        Returns: { product_id: string; quantity: number }[];
      };
      confirm_future_order: {
        Args: { p_kind: string; p_id: string; p_actual_date?: string | null; p_expected_date?: string | null };
        Returns: { status: "confirmed" | "changed" | "already_checked"; warnings?: string[] };
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
