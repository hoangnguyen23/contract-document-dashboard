-- Dossier types and the documents each one needs. A dossier may have a type; when it has one, the dossier page
-- shows what is still missing and a supervisor cannot confirm the dossier complete until every required kind of
-- document is there and not expired.

create table dossier_types (
    code        varchar(40)  primary key,
    name        varchar(200) not null,
    description varchar(500),
    active      boolean      not null default true,
    sort_order  int          not null default 100
);

create table dossier_type_requirements (
    dossier_type_code   varchar(40) not null references dossier_types(code) on delete cascade,
    document_type_code  varchar(40) not null references document_types(code),
    required            boolean     not null default true,
    note                varchar(300),
    sort_order          int         not null default 100,
    primary key (dossier_type_code, document_type_code)
);

alter table dossiers add column type_code varchar(40) references dossier_types(code);

insert into document_types (code, name, description, has_expiry, sort_order) values
  ('BAO_CAO_TAI_CHINH', 'Báo cáo tài chính', 'Báo cáo tài chính năm gần nhất (đã kiểm toán nếu có)', false, 62),
  ('PHUONG_AN_KD', 'Phương án kinh doanh / sử dụng vốn', null, false, 64),
  ('BAO_LANH', 'Thư bảo lãnh', 'Thư bảo lãnh do ngân hàng phát hành', true, 66)
on conflict (code) do nothing;

insert into dossier_types (code, name, description, sort_order) values
  ('MO_TAI_KHOAN', 'Mở tài khoản và dịch vụ thanh toán', 'Mở tài khoản thanh toán, Internet Banking, thu hộ', 10),
  ('VAY_VON', 'Cấp tín dụng / vay vốn', 'Hạn mức tín dụng, vay ngắn, trung và dài hạn', 20),
  ('BAO_LANH', 'Phát hành bảo lãnh', 'Bảo lãnh dự thầu, thực hiện hợp đồng, thanh toán', 30),
  ('THAY_DOI_THONG_TIN', 'Thay đổi thông tin khách hàng', 'Thay đổi người đại diện, địa chỉ, vốn điều lệ', 40);

insert into dossier_type_requirements (dossier_type_code, document_type_code, required, note, sort_order) values
  ('MO_TAI_KHOAN', 'DE_NGHI_DICH_VU', true, 'Giấy đề nghị mở tài khoản kiêm đăng ký dịch vụ', 10),
  ('MO_TAI_KHOAN', 'DKKD', true, null, 20),
  ('MO_TAI_KHOAN', 'GIAY_TO_NDD', true, 'Căn cước của người đại diện theo pháp luật', 30),
  ('MO_TAI_KHOAN', 'UY_QUYEN', false, 'Khi người giao dịch không phải người đại diện', 40),
  ('MO_TAI_KHOAN', 'DIEU_LE', false, null, 50),
  ('VAY_VON', 'DE_NGHI_DICH_VU', true, 'Giấy đề nghị cấp tín dụng', 10),
  ('VAY_VON', 'DKKD', true, null, 20),
  ('VAY_VON', 'DIEU_LE', true, null, 30),
  ('VAY_VON', 'GIAY_TO_NDD', true, null, 40),
  ('VAY_VON', 'BAO_CAO_TAI_CHINH', true, 'Hai năm gần nhất', 50),
  ('VAY_VON', 'PHUONG_AN_KD', true, null, 60),
  ('VAY_VON', 'BIEN_BAN', true, 'Biên bản họp/nghị quyết đồng ý vay của HĐTV hoặc HĐQT', 70),
  ('VAY_VON', 'HOP_DONG', true, 'Hợp đồng tín dụng đã ký', 80),
  ('VAY_VON', 'UY_QUYEN', false, null, 90),
  ('BAO_LANH', 'DE_NGHI_DICH_VU', true, 'Giấy đề nghị phát hành bảo lãnh', 10),
  ('BAO_LANH', 'DKKD', true, null, 20),
  ('BAO_LANH', 'GIAY_TO_NDD', true, null, 30),
  ('BAO_LANH', 'HOP_DONG', true, 'Hợp đồng gốc giữa khách hàng và bên nhận bảo lãnh', 40),
  ('BAO_LANH', 'BAO_LANH', true, null, 50),
  ('BAO_LANH', 'UY_QUYEN', false, null, 60),
  ('THAY_DOI_THONG_TIN', 'DE_NGHI_DICH_VU', true, 'Giấy đề nghị thay đổi thông tin', 10),
  ('THAY_DOI_THONG_TIN', 'DKKD', true, 'Giấy chứng nhận đăng ký doanh nghiệp mới nhất', 20),
  ('THAY_DOI_THONG_TIN', 'BIEN_BAN', true, 'Biên bản/nghị quyết về việc thay đổi', 30),
  ('THAY_DOI_THONG_TIN', 'GIAY_TO_NDD', false, 'Khi thay đổi người đại diện', 40);

-- Required kinds of documents in a dossier's checklist, and how many of them are present (not expired). Used for the
-- progress shown in dossier lists; the dossier page computes the same per kind of document.
create function dossier_checklist_counts(p_dossier uuid, out total int, out met int) language sql stable as $$
  select count(*)::int,
         count(*) filter (where exists (
           select 1 from documents doc where doc.dossier_id = p_dossier and doc.deleted_at is null
             and doc.type_code = r.document_type_code and (doc.expires_on is null or doc.expires_on >= current_date)))::int
  from dossiers d join dossier_type_requirements r on r.dossier_type_code = d.type_code and r.required
  where d.id = p_dossier
$$;
