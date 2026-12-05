export function dateCaption(iso: string) {
  const [year, month, day] = iso.split('-');
  return year && month && day ? Number(day) + ' tháng ' + Number(month) + ' năm ' + year : '';
}
