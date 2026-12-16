import { PageHeader } from '@/components/ui/Page';
import { Card, CardContent } from '@/components/ui/Card';
import { GraphView } from './GraphView';

/** The whole network of customers, the people acting for them, their dossiers and papers. */
export default function NetworkPage() {
  return (
    <div className="max-w-[90rem] mx-auto">
      <PageHeader title="Sơ đồ quan hệ"
        description="Ai đại diện, ủy quyền hay ký cho công ty nào; một người đứng sau nhiều công ty hiện thành nút vàng viền đứt, giấy tờ mâu thuẫn nhau nối bằng đường đỏ. Bấm vào một nút để xem chi tiết và mở hồ sơ." />
      <Card><CardContent><GraphView /></CardContent></Card>
    </div>
  );
}
