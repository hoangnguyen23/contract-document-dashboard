import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function useLinkedRecord<T>(collection: 'rounds' | 'notices', select: Dispatch<SetStateAction<T | null>>) {
  const [params, setParams] = useSearchParams();
  const id = params.get('id');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setError(undefined);
    select(null);
    function clearLink() {
      setParams(previous => {
        const next = new URLSearchParams(previous);
        if (next.get('id') === id) next.delete('id');
        return next;
      }, { replace: true });
    }
    if (!uuid.test(id)) {
      setError('Mã đối tượng trong đường dẫn không hợp lệ.');
      clearLink();
      return;
    }
    apiClient.get<T>(`/api/v1/${collection}/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) select(data); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(formatApiError(failure).message); })
      .finally(() => { if (!controller.signal.aborted) clearLink(); });
    return () => controller.abort();
  }, [id, collection, select, setParams]);
  return { error, loading: !!id };
}
